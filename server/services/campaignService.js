/**
 * Disparos: manda uma mensagem do dono a uma lista de contatos que aceitou receber, um por vez.
 * Quem começa um disparo é sempre o dono, no painel. O Muse prepara mensagens e áudios, mas não envia.
 */
const crypto = require('crypto');
const db = require('../db/database');
const files = require('./agent/files');
const crmService = require('./crmService');
const suppression = require('./suppression');
const pacing = require('./pacingService');
const chatHistory = require('./storage/chatHistory');
const notificationService = require('./notificationService');
const { publish } = require('./events');
const pulse = require('../utils/pulse');
const { canSend } = require('../utils/schedule');
const { fill, slug, variablesIn } = require('../utils/fill');

const MAX_CONTACTS = 2000;
const MAX_VERSIONS = 10;
const MAX_ERRORS = 5;
const MIN_GAP = 20000; // entre dois envios quaisquer
const REPLY_WINDOW = 7 * 86400000;
const EXIT_LINE = 'Para não receber mais, responda PARAR.';
const DEFAULT_PACE = { intervalo: 45, limite: 50, inicio: '09:00', fim: '19:00', domingo: false };
const LEAVE = /^\s*(sair|parar|pare|stop|descadastrar|remover|cancelar inscri[cç][aã]o|n[aã]o (quero|desejo)( mais)? receber( mais)?( mensagens| mensagem| nada)?|me (tira|tire|remova|remove) da lista)\s*[.!]*\s*$/i;
const RETURN = /^\s*voltar\s*[.!]*\s*$/i;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const fail = (status, message) => Object.assign(new Error(message), { status });
const clip = (value, max) => String(value ?? '').trim().slice(0, max);
const canonical = (digits) => digits.replace(/^(55\d{2})9(\d{8})$/, '$1$2'); // o WhatsApp guarda alguns sem o nono dígito

let busy = false;
let errors = 0;
const waiting = new Map(); // por que cada disparo em andamento está parado agora

/** 55 + DDD + número, com ou sem pontuação. Outro país, só com o + na frente. */
function readPhone(raw) {
    const text = String(raw ?? '').trim();
    let digits = text.replace(/\D/g, '').replace(/^0+/, '');
    if (text.startsWith('+') && !digits.startsWith('55')) return digits.length >= 8 && digits.length <= 15 ? digits : null;
    if (digits.length === 10 || digits.length === 11) digits = `55${digits}`;
    return /^55[1-9]\d(9\d{8}|[2-9]\d{7})$/.test(digits) ? digits : null;
}

// --- MENSAGENS ---

const converted = new Map();
/** O WhatsApp só mostra como nota de voz o que está em ogg/opus: converte uma vez por arquivo. */
async function openFile(given) {
    const item = files.check(given);
    if (item.kind !== 'audio') return item;
    const { mtimeMs, size } = require('fs').statSync(item.file);
    const key = `${item.file}:${mtimeMs}:${size}`;
    if (!converted.has(key) || !require('fs').existsSync(converted.get(key).file)) converted.set(key, await files.prepare({ ...item, kind: 'voice' }));
    return converted.get(key);
}

/** As mensagens de uma versão, na ordem de envio, já com os dados do contato e a saída. */
async function compose(version, contact) {
    const text = fill(version.texto, contact);
    const item = version.arquivo ? await openFile(fill(version.arquivo, contact)) : null;
    const captioned = item && files.canCaption(item);
    const farewell = /\bparar\b/i.test(text) ? '' : EXIT_LINE;
    const words = [text, farewell].filter(Boolean).join('\n\n');
    const messages = [];
    if (item) messages.push({ content: files.payload(item, captioned ? words : ''), text: files.describe(item, captioned ? text : ''), item });
    if (!captioned) messages.push({ content: { text: words }, text: words }); // depois do áudio vai o texto, ou ao menos a saída
    return messages;
}

function normalizePace(p = {}) {
    const time = (value, fallback) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : fallback);
    const number = (value, fallback, min, max) => Math.min(max, Math.max(min, Math.round(Number(value)) || fallback));
    const pace = {
        intervalo: number(p.intervalo, DEFAULT_PACE.intervalo, 20, 3600),
        limite: number(p.limite, DEFAULT_PACE.limite, 1, 300),
        inicio: time(p.inicio, DEFAULT_PACE.inicio),
        fim: time(p.fim, DEFAULT_PACE.fim),
        domingo: !!p.domingo
    };
    if (pace.fim <= pace.inicio) throw fail(400, 'O horário final precisa ser depois do inicial.');
    return pace;
}

function normalizeVersions(list, columns) {
    if (!Array.isArray(list) || list.length > MAX_VERSIONS) throw fail(400, `Use de 1 a ${MAX_VERSIONS} mensagens.`);
    const known = new Set([...columns, 'nome', 'primeiro_nome', 'telefone']);
    return list.map((v, i) => {
        const version = { texto: clip(v?.texto, 3500), arquivo: clip(v?.arquivo, 500) };
        if (!version.texto && !version.arquivo) throw fail(400, `A mensagem ${i + 1} está vazia.`);
        const unknown = [...variablesIn(version.texto), ...variablesIn(version.arquivo)].find((name) => !known.has(name));
        if (unknown !== undefined) throw fail(400, `A mensagem ${i + 1} usa {${unknown}}, mas a lista não tem essa coluna.`);
        const fixed = version.arquivo && !variablesIn(version.arquivo).length ? files.check(version.arquivo) : null;
        if (version.arquivo && version.texto.length > 900 && fixed?.kind !== 'audio') throw fail(400, `A mensagem ${i + 1} passa de 900 caracteres, o limite da legenda.`);
        return version;
    });
}

// --- CONSULTAS ---

const parse = (row) => ({ ...row, columns: JSON.parse(row.columns), versions: JSON.parse(row.versions), pace: JSON.parse(row.pace) });
/** kind marca o que não é um disparo do dono: a prospecção usa a mesma fila, mas tem operações próprias. */
async function find(sessionId, id) {
    const row = await db.get("SELECT * FROM disparos WHERE id = ? AND session_id = ? AND status != 'excluido' AND kind IS NULL", [String(id || ''), sessionId]);
    if (!row) throw fail(404, 'Disparo não encontrado.');
    return parse(row);
}
async function editable(sessionId, id) {
    const campaign = await find(sessionId, id);
    if (!['rascunho', 'pausado', 'agendado'].includes(campaign.status)) throw fail(409, 'Pause o disparo antes de mudar.');
    return campaign;
}

async function pause(campaign, reason, warn = false) {
    await db.run("UPDATE disparos SET status = 'pausado', reason = ? WHERE id = ? AND status IN ('rodando', 'agendado')", [reason, campaign.id]);
    if (warn) await notificationService.create(campaign.session_id, campaign.kind || 'campaign', campaign.kind ? `A prospecção parou. ${reason}` : `O disparo "${campaign.name}" parou. ${reason}`);
}

async function sentToday(sessionId, kind = null) {
    const midnight = new Date().setHours(0, 0, 0, 0);
    const row = await db.get('SELECT COUNT(*) AS n FROM disparo_contatos c JOIN disparos d ON d.id = c.campaign_id WHERE d.session_id = ? AND d.kind IS ? AND c.sent_at >= ?', [sessionId, kind, midnight]);
    return row.n;
}

async function insertContacts(campaign, rows) {
    const { total } = await db.get('SELECT COUNT(*) AS total FROM disparo_contatos WHERE campaign_id = ?', [campaign.id]);
    if (total + rows.length > MAX_CONTACTS) throw fail(400, `Cada disparo aceita até ${MAX_CONTACTS.toLocaleString('pt-BR')} contatos.`);
    await db.run(
        `INSERT OR IGNORE INTO disparo_contatos (campaign_id, phone, phone_key, name, vars)
         SELECT ?, value ->> 'phone', value ->> 'key', value ->> 'name', value ->> 'vars' FROM json_each(?)`,
        [campaign.id, JSON.stringify(rows)]
    );
}

async function startOver(id) {
    const used = await db.get("SELECT 1 FROM disparo_contatos WHERE campaign_id = ? AND status != 'pendente'", [id]);
    if (used) throw fail(409, 'Este disparo já enviou mensagens. Crie outro para usar uma lista nova.');
    await db.run('DELETE FROM disparo_contatos WHERE campaign_id = ?', [id]);
}

// --- O QUE O DONO FAZ NO PAINEL ---

const operations = {
    async disparoCriar(sessionId, { nome }) {
        const id = crypto.randomUUID().slice(0, 8);
        // Quem responde a um disparo é atendido pelo Muse, a não ser que o dono desligue isso na revisão.
        await db.run('INSERT INTO disparos (id, session_id, name, status, columns, versions, pace, attend, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)', [
            id, sessionId, clip(nome, 80) || 'Disparo', 'rascunho', '[]', '[]', JSON.stringify(DEFAULT_PACE), Date.now()
        ]);
        return { disparoCriado: id };
    },
    /** A lista vem em partes, porque o Espaço limita o tamanho de cada pedido. inicio: troca a lista anterior. */
    async disparoContatos(sessionId, { id, inicio, colunas, contatos }) {
        const campaign = await editable(sessionId, id);
        if (!Array.isArray(contatos) || contatos.length > 1000) throw fail(400, 'Mande até 1.000 contatos por vez.');
        const columns = Array.isArray(colunas) ? colunas.map((c) => slug(clip(c, 40))).filter(Boolean).slice(0, 30) : campaign.columns;
        const rows = [];
        for (const c of contatos) {
            const phone = readPhone(c?.telefone);
            if (!phone) continue;
            const vars = Object.fromEntries(Object.entries(c.dados || {}).slice(0, 30).map(([k, v]) => [slug(k), clip(v, 500)]).filter(([k, v]) => k && v));
            rows.push({ phone, key: canonical(phone), name: clip(c.nome, 80).replace(/\s+/g, ' '), vars: JSON.stringify(vars) });
        }
        if (inicio) await startOver(id);
        await insertContacts(campaign, rows);
        await db.run('UPDATE disparos SET columns = ? WHERE id = ?', [JSON.stringify(columns), id]);
    },
    /** Usa os contatos que já estão no Atendeu, por etiqueta ou etapa. */
    async disparoDosContatos(sessionId, { id, etiqueta, etapa }) {
        const campaign = await editable(sessionId, id);
        const where = ["session_id = ?", "chat_id LIKE '%@s.whatsapp.net'", 'COALESCE(opted_out, 0) = 0'];
        const params = [sessionId];
        if (etiqueta) where.push('EXISTS (SELECT 1 FROM json_each(leads.tags) WHERE value = ?)') && params.push(String(etiqueta));
        if (etapa) where.push('status = ?') && params.push(String(etapa));
        const rows = (await db.all(`SELECT chat_id, name, email FROM leads WHERE ${where.join(' AND ')} ORDER BY last_update DESC LIMIT ${MAX_CONTACTS + 1}`, params)).map((l) => {
            const phone = l.chat_id.split('@')[0];
            return { phone, key: canonical(phone), name: /[a-zà-ú]/i.test(l.name || '') ? l.name : '', vars: JSON.stringify(l.email ? { email: l.email } : {}) };
        });
        if (!rows.length) throw fail(400, 'Nenhum contato com este filtro pode receber mensagens.');
        await startOver(id);
        await insertContacts(campaign, rows);
        await db.run('UPDATE disparos SET columns = ? WHERE id = ?', ['["email"]', id]);
    },
    async disparoSalvar(sessionId, { id, nome, versoes, ritmo, atender, etiqueta }) {
        const campaign = await editable(sessionId, id);
        await db.run('UPDATE disparos SET name = ?, versions = ?, pace = ?, attend = ?, tag = ? WHERE id = ?', [
            clip(nome, 80) || campaign.name,
            JSON.stringify(versoes === undefined ? campaign.versions : normalizeVersions(versoes, campaign.columns)),
            JSON.stringify(normalizePace(ritmo || campaign.pace)),
            (atender === undefined ? campaign.attend : atender) ? 1 : 0,
            etiqueta === undefined ? campaign.tag : clip(etiqueta, 40) || null,
            id
        ]);
    },
    /** em: hora marcada para começar; sem ela, começa já. */
    async disparoIniciar(sessionId, { id, aceitaram, em }) {
        const campaign = await editable(sessionId, id);
        if (aceitaram !== true) throw fail(400, 'Confirme que estas pessoas aceitaram receber as suas mensagens.');
        if (!campaign.versions.length) throw fail(400, 'Escreva ao menos uma mensagem.');
        normalizeVersions(campaign.versions, campaign.columns); // a lista ou os arquivos podem ter mudado desde que salvou
        if (!(await db.get("SELECT 1 FROM disparo_contatos WHERE campaign_id = ? AND status = 'pendente'", [id]))) throw fail(400, 'Não há contatos esperando nesta lista.');
        const at = Number(em) || 0;
        if (at && at < Date.now()) throw fail(400, 'Escolha um horário que ainda não passou.');
        errors = 0;
        await db.run('UPDATE disparos SET status = ?, reason = NULL, consent_at = ?, start_at = ?, started_at = COALESCE(started_at, ?), request = NULL WHERE id = ?', [
            at ? 'agendado' : 'rodando', Date.now(), at || null, at || Date.now(), id
        ]);
    },
    async disparoPausar(sessionId, { id }) {
        await pause(await find(sessionId, id), 'Pausado por você.');
    },
    async disparoExcluir(sessionId, { id }) {
        const campaign = await find(sessionId, id);
        if (campaign.status === 'rodando') throw fail(409, 'Pause o disparo antes de excluir.');
        // Quem recebeu ainda pode responder PARAR: fica só o número, sem nome nem dados.
        await db.run('DELETE FROM disparo_contatos WHERE campaign_id = ? AND sent_at IS NULL', [id]);
        await db.run("UPDATE disparo_contatos SET name = '', vars = '{}' WHERE campaign_id = ?", [id]);
        await db.run("UPDATE disparos SET status = 'excluido', versions = '[]', request = NULL WHERE id = ?", [id]);
    },
    /** Começa outro disparo com as mesmas mensagens: para todos de novo, ou só para quem não respondeu. */
    async disparoRepetir(sessionId, { id, semResposta }) {
        const source = await find(sessionId, id);
        const { disparoCriado } = await operations.disparoCriar(sessionId, { nome: `${source.name} (2)` });
        await db.run('UPDATE disparos SET columns = ?, versions = ?, pace = ?, attend = ?, tag = ? WHERE id = ?', [
            JSON.stringify(source.columns), JSON.stringify(source.versions), JSON.stringify(source.pace), source.attend, source.tag, disparoCriado
        ]);
        await db.run(
            `INSERT INTO disparo_contatos (campaign_id, phone, phone_key, name, vars)
             SELECT ?, phone, phone_key, name, vars FROM disparo_contatos WHERE campaign_id = ? AND left_at IS NULL AND status != 'sem_whatsapp' ${semResposta ? 'AND replied_at IS NULL' : ''}`,
            [disparoCriado, id]
        );
        return { disparoCriado };
    },
    /** Manda uma mensagem para o próprio número conectado, com os dados do primeiro contato. */
    async disparoTeste(sessionId, { id, versao }, manager) {
        const campaign = await find(sessionId, id);
        const { connection } = manager.getSession(sessionId);
        const sock = connection.isConnected && connection.getSocket();
        if (!sock?.user?.id) throw fail(503, 'O WhatsApp está desconectado.');
        const version = campaign.versions[Number(versao)];
        if (!version) throw fail(404, 'Salve a mensagem antes de testar.');
        const row = await db.get('SELECT phone, name, vars FROM disparo_contatos WHERE campaign_id = ? ORDER BY id LIMIT 1', [id]);
        for (const { content } of await compose(version, row ? { ...row, vars: JSON.parse(row.vars) } : { phone: '', name: 'Maria', vars: {} })) {
            await sock.sendMessage(`${sock.user.id.split(/[:@]/)[0]}@s.whatsapp.net`, content);
        }
    },
    /** O dono descreve o que quer; o Muse grava os áudios e devolve as mensagens como rascunho. */
    async disparoPedir(sessionId, { id, instrucao }) {
        await editable(sessionId, id);
        await db.run('UPDATE disparos SET request = ?, request_at = NULL, request_wakes = 0 WHERE id = ?', [clip(instrucao, 2000) || null, id]);
    }
};

// --- ENVIO ---

const windowGate = (pace, sent) => canSend({ windowEnabled: true, start: pace.inicio, end: pace.fim, sunday: pace.domingo, dailyLimit: pace.limite }, sent);

/** Um contato por vez, na ordem da lista. Volta sozinho quando a janela abre ou o WhatsApp reconecta. */
async function tick(manager, now = Date.now()) {
    if (busy) return;
    busy = true;
    try {
        await db.run("UPDATE disparos SET status = 'rodando', started_at = start_at WHERE status = 'agendado' AND start_at <= ?", [now]);
        // Um disparo por vez. A prospecção fica sempre ligada, então anda ao lado dele, com a contagem própria.
        for (const kind of ['kind IS NULL', 'kind IS NOT NULL']) {
            const row = await db.get(`SELECT * FROM disparos WHERE status = 'rodando' AND ${kind} ORDER BY started_at LIMIT 1`);
            const session = row && manager.getSession(row.session_id);
            if (session && (await advance(parse(row), session, now))) return;
        }
    } catch (err) {
        console.error('[Disparos]', err.message);
    } finally {
        busy = false;
    }
}

/** Devolve true quando tratou um contato. */
async function advance(campaign, { config, connection }, now) {
    const wait = (motivo, ate = null) => {
        const before = waiting.get(campaign.id);
        if (before?.motivo !== motivo || before?.ate !== ate) pulse.bump();
        waiting.set(campaign.id, { motivo, ate });
        return false;
    };
    const contact = await db.get("SELECT * FROM disparo_contatos WHERE campaign_id = ? AND status = 'pendente' ORDER BY id LIMIT 1", [campaign.id]);
    if (!contact) {
        if (campaign.kind) return wait('nenhuma empresa aprovada na fila');
        waiting.delete(campaign.id);
        await db.run("UPDATE disparos SET status = 'concluido', reason = NULL WHERE id = ? AND status = 'rodando'", [campaign.id]);
        await notificationService.create(config.id, 'campaign', `O disparo "${campaign.name}" terminou.`);
        return true;
    }
    const sock = connection.isConnected && connection.getSocket();
    if (!sock) return wait('WhatsApp desconectado');
    const sent = await sentToday(config.id, campaign.kind);
    for (const gate of [windowGate(campaign.pace, sent), await pacing.check(config.id, config)]) if (!gate.ok) return wait(gate.reason, gate.until);
    const own = await db.get('SELECT MAX(c.sent_at) AS at FROM disparo_contatos c JOIN disparos d ON d.id = c.campaign_id WHERE d.kind IS ?', [campaign.kind]);
    const any = await db.get('SELECT MAX(sent_at) AS at FROM disparo_contatos');
    const next = Math.max((own.at || 0) + campaign.pace.intervalo * 1000, (any.at || 0) + MIN_GAP);
    if (now < next) return wait('intervalo entre envios', next);
    waiting.delete(campaign.id);
    await sendTo(campaign, { ...contact, vars: JSON.parse(contact.vars) }, sock, config.id);
    return true;
}

async function sendTo(campaign, contact, sock, sessionId) {
    const mark = (status, error = null) => db.run('UPDATE disparo_contatos SET status = ?, error = ? WHERE id = ?', [status, error, contact.id]);
    let found;
    try {
        [found] = (await sock.onWhatsApp(`${contact.phone}@s.whatsapp.net`)) || [];
    } catch (err) {
        if (++errors >= MAX_ERRORS) await pause(campaign, `O WhatsApp recusou várias consultas seguidas (${err.message}).`, true);
        return;
    }
    if (!found?.exists) return void (await mark('sem_whatsapp'));
    const chatId = found.jid?.endsWith('@s.whatsapp.net') ? found.jid : `${contact.phone}@s.whatsapp.net`;
    const known = await crmService.getLead(sessionId, chatId);
    const left = await db.get('SELECT 1 FROM disparo_contatos WHERE phone_key = ? AND left_at IS NOT NULL LIMIT 1', [contact.phone_key]);
    if (known?.opted_out || left || (await suppression.has(sessionId, chatId))) return void (await mark('saiu', 'Pediu para não receber.'));

    const { n } = await db.get('SELECT COUNT(*) AS n FROM disparo_contatos WHERE campaign_id = ? AND sent_at IS NOT NULL', [campaign.id]);
    const version = n % campaign.versions.length;
    let delivered = 0;
    try {
        const messages = await compose(campaign.versions[version], contact);
        await crmService.ensureContact(sessionId, chatId, contact.name);
        if (campaign.attend) await db.run('UPDATE leads SET allowed = 1 WHERE session_id = ? AND chat_id = ?', [sessionId, chatId]);
        await mark('enviando');
        for (const { content, text, item } of messages) {
            if (delivered) await sleep(1500);
            const sent = await sock.sendMessage(chatId, content);
            if (!delivered++) {
                await db.run('UPDATE disparo_contatos SET version = ?, sent_at = ?, chat_id = ?, wa_id = ? WHERE id = ?', [version, Date.now(), chatId, sent?.key?.id || null, contact.id]);
            }
            // Quando a pessoa responder, o Muse sabe do que ela está falando.
            await chatHistory.addCampaignMessage(sessionId, chatId, text, {
                waId: sent?.key?.id, media: item && item.file.startsWith(require('./mediaStore').DIR) ? item.file : null, waveform: item?.waveform, seconds: item?.seconds
            });
        }
        await mark('enviado');
        if (campaign.tag) await crmService.addTag(sessionId, chatId, campaign.tag);
        errors = 0;
    } catch (err) {
        await mark('falhou', `${delivered ? 'Só parte da mensagem saiu: ' : ''}${err.message}`.slice(0, 300));
        // Também conta como envio do intervalo, para uma falha não virar uma rajada de tentativas.
        if (!delivered) await db.run('UPDATE disparo_contatos SET sent_at = ? WHERE id = ?', [Date.now(), contact.id]);
        if (++errors >= MAX_ERRORS) await pause(campaign, `Foram ${MAX_ERRORS} falhas seguidas. A última: ${err.message}`, true);
    }
    if (delivered) await pacing.record(sessionId);
}

// --- RESPOSTAS E SAÍDA ---

/** "Parar" vale para quem recebeu um disparo ou uma sequência. Devolve o que responder, ou null se a mensagem é outra coisa. */
async function exit(sessionId, chatId, text) {
    const leaving = LEAVE.test(text);
    if (!leaving && !RETURN.test(text)) return null;
    const key = canonical(chatId.split('@')[0]);
    const received = await db.get(
        `SELECT c.campaign_id, c.left_at FROM disparo_contatos c JOIN disparos d ON d.id = c.campaign_id
         WHERE d.session_id = ? AND c.phone_key = ? AND c.sent_at IS NOT NULL ORDER BY c.sent_at DESC LIMIT 1`,
        [sessionId, key]
    );
    const followed = await db.get("SELECT 1 FROM followup_jobs WHERE session_id = ? AND chat_id = ? AND status IN ('pending', 'completed') LIMIT 1", [sessionId, chatId]);
    const lead = await crmService.getLead(sessionId, chatId);
    if (leaving ? !received && !followed : !received?.left_at && !lead?.opted_out) return null;
    if (received) await db.run('UPDATE disparo_contatos SET left_at = ? WHERE phone_key = ? AND sent_at IS NOT NULL', [leaving ? Date.now() : null, key]);
    if (leaving) await suppression.add(sessionId, chatId);
    await crmService.setOptOut(sessionId, chatId, leaving); // ao voltar, também tira o bloqueio
    if (leaving && received) {
        const total = await db.get('SELECT COUNT(*) AS sent, COUNT(left_at) AS gone FROM disparo_contatos WHERE campaign_id = ? AND sent_at IS NOT NULL', [received.campaign_id]);
        if (total.gone >= 5 && total.gone / total.sent >= 0.08) {
            const campaign = await db.get('SELECT * FROM disparos WHERE id = ?', [received.campaign_id]);
            await pause(campaign, `${total.gone} de ${total.sent} pessoas pediram para sair. Reveja a lista e a mensagem.`, campaign.status === 'rodando');
        }
    }
    return leaving ? 'Pronto, você não receberá mais estas mensagens. Se mudar de ideia, responda VOLTAR.' : 'Certo, você voltou a receber as mensagens.';
}

/** A pessoa escreveu depois de receber um disparo: conta como resposta, uma vez. */
async function replied(sessionId, chatId, now = Date.now()) {
    const row = await db.get(
        `SELECT c.id, c.campaign_id FROM disparo_contatos c JOIN disparos d ON d.id = c.campaign_id
         WHERE d.session_id = ? AND c.phone_key = ? AND c.replied_at IS NULL AND c.sent_at > ? ORDER BY c.sent_at DESC LIMIT 1`,
        [sessionId, canonical(chatId.split('@')[0]), now - REPLY_WINDOW]
    );
    if (!row) return false;
    await db.run('UPDATE disparo_contatos SET replied_at = ? WHERE id = ?', [now, row.id]);
    publish('campaign_reply', sessionId, chatId, { campaign: row.campaign_id });
    return true;
}

/** Desligou no meio de um envio: a mensagem pode ter chegado, então não repito. */
const recover = () =>
    db.run("UPDATE disparo_contatos SET status = 'falhou', error = 'O programa desligou durante o envio. A pessoa pode ter recebido.' WHERE status = 'enviando'");

// --- PRIVACIDADE ---

const mine = (sql, sessionId, chatId) => [`${sql} phone_key = ? AND campaign_id IN (SELECT id FROM disparos WHERE session_id = ?)`, [canonical(chatId.split('@')[0]), sessionId]];
async function forgetContact(sessionId, chatId) {
    await db.run('DELETE FROM prospects WHERE session_id = ? AND phone_key = ?', [sessionId, canonical(chatId.split('@')[0])]);
    await db.run(...mine("DELETE FROM disparo_contatos WHERE sent_at IS NULL AND", sessionId, chatId));
    await db.run(...mine("UPDATE disparo_contatos SET name = '', vars = '{}', phone = 'removido', phone_key = 'removido-' || id, chat_id = NULL, wa_id = NULL WHERE", sessionId, chatId));
}
const received = (sessionId, chatId) =>
    db.all(
        `SELECT d.name AS disparo, c.sent_at AS enviado, c.replied_at AS respondeu, c.left_at AS saiu, c.vars AS dados FROM disparo_contatos c JOIN disparos d ON d.id = c.campaign_id
         WHERE d.session_id = ? AND c.phone_key = ?`,
        [sessionId, canonical(chatId.split('@')[0])]
    );

// --- PAINEL E MUSE ---

const waitingFor = (row) => (row.status === 'rodando' && waiting.get(row.id)) || null;

async function overview(sessionId, limit = 50) {
    const rows = await db.all("SELECT * FROM disparos WHERE session_id = ? AND kind IS NULL AND status != 'excluido' ORDER BY created_at DESC LIMIT ?", [sessionId, limit]);
    const counts = await db.all(
        `SELECT campaign_id, COUNT(*) AS total, SUM(status IN ('pendente', 'enviando')) AS pendentes, SUM(status = 'enviado') AS enviados, SUM(status = 'falhou') AS falhas,
            SUM(status = 'sem_whatsapp') AS semWhatsapp, SUM(status = 'saiu') AS pulados, COUNT(left_at) AS sairam, COUNT(replied_at) AS responderam,
            SUM(COALESCE(receipt, 0) >= 2) AS entregues, SUM(COALESCE(receipt, 0) >= 3) AS lidas
         FROM disparo_contatos WHERE campaign_id IN (SELECT id FROM disparos WHERE session_id = ?) GROUP BY campaign_id`,
        [sessionId]
    );
    const empty = { total: 0, pendentes: 0, enviados: 0, falhas: 0, semWhatsapp: 0, pulados: 0, sairam: 0, responderam: 0, entregues: 0, lidas: 0 };
    return {
        hoje: await sentToday(sessionId),
        maximo: MAX_CONTACTS,
        saida: EXIT_LINE,
        campanhas: rows.map((r) => {
            const { campaign_id: _, ...numbers } = counts.find((c) => c.campaign_id === r.id) || empty;
            return {
                id: r.id, nome: r.name, status: r.status, motivo: r.reason, criado: r.created_at, iniciado: r.started_at, comeca: r.start_at, pedido: r.request, atender: !!r.attend, etiqueta: r.tag,
                colunas: JSON.parse(r.columns), versoes: JSON.parse(r.versions), ritmo: JSON.parse(r.pace), ...numbers,
                espera: waitingFor(r)
            };
        })
    };
}

const FILTERS = { responderam: 'c.replied_at IS NOT NULL', falhas: "c.status IN ('falhou', 'sem_whatsapp')", sairam: "(c.left_at IS NOT NULL OR c.status = 'saiu')", pendentes: "c.status = 'pendente'" };
async function detail(sessionId, id, page = 0, filter = '') {
    const rows = await db.all(
        `SELECT c.* FROM disparo_contatos c JOIN disparos d ON d.id = c.campaign_id
         WHERE c.campaign_id = ? AND d.session_id = ? ${FILTERS[filter] ? `AND ${FILTERS[filter]}` : ''} ORDER BY c.id LIMIT 50 OFFSET ?`,
        [String(id), sessionId, Math.max(0, Math.floor(Number(page)) || 0) * 50]
    );
    return rows.map((r) => ({
        telefone: r.phone, nome: r.name, dados: JSON.parse(r.vars), status: r.left_at ? 'pediu_saida' : r.status, versao: r.version, em: r.sent_at, chat: r.chat_id,
        recibo: r.receipt, respondeu: r.replied_at, erro: r.error
    }));
}

/** Pedidos do dono que esperam o Muse preparar as mensagens. */
const requests = (sessionId) => db.all("SELECT id, name, request_at, request_wakes FROM disparos WHERE session_id = ? AND request IS NOT NULL AND status IN ('rascunho', 'pausado')", [sessionId]);
const markWoken = (id, now) => db.run('UPDATE disparos SET request_at = ?, request_wakes = request_wakes + 1 WHERE id = ?', [now, id]);

async function saveVersions(sessionId, id, versoes) {
    await operations.disparoSalvar(sessionId, { id, versoes });
    await db.run('UPDATE disparos SET request = NULL WHERE id = ?', [id]);
    await notificationService.create(sessionId, 'campaign', 'O Muse preparou as mensagens do disparo. Confira e inicie quando quiser.');
}

module.exports = {
    operations, tick, exit, replied, recover, forgetContact, received, overview, detail, requests, markWoken, saveVersions, find, parse, normalizePace, normalizeVersions, canonical, sentToday, waitingFor, readPhone, LEAVE, MAX_CONTACTS
};
