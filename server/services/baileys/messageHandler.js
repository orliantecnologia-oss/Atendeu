/** Atendimento: o que acontece com cada mensagem do WhatsApp, desde a chegada até a resposta do Muse sair. */
const db = require('../../db/database');
const chatHistory = require('../storage/chatHistory');
const followupService = require('../followupService');
const crmService = require('../crmService');
const catalogService = require('../catalogService');
const schedulingService = require('../schedulingService');
const notificationService = require('../notificationService');
const knowledgeBase = require('../knowledgeBase');
const webhookDispatcher = require('../webhookDispatcher');
const notesService = require('../notesService');
const learningService = require('../learningService');
const orderService = require('../orderService');
const mediaStore = require('../mediaStore');
const campaignService = require('../campaignService');
const linkService = require('../linkService');
const ratingService = require('../ratingService');
const files = require('../agent/files');
const agentQueue = require('../agent/queue');
const guardrails = require('../ai/guardrails');
const pulse = require('../../utils/pulse');
const { publish } = require('../events');
const { isOpen, nextOpening, describeMoment, isOn } = require('../../utils/schedule');
const { samePhone } = require('../../utils/phone');
const catalogHandler = require('./catalogHandler');
const { sentAt } = require('./connection');
const { buildSystemPrompt } = require('../ai/prompt');
const { executeCommands } = require('./commandExecutor');

const HUMAN_TRIGGERS = /\b(atendente|humano|falar com (algu[eé]m|uma pessoa)|pessoa (de verdade|real)|gerente|reclama[cç][aã]o|procon)\b/i;
const SCHEDULING_TRIGGERS = /\b(agend\w*|marcar|remarcar|desmarcar|hor[aá]rios?|consulta|vagas?|dispon[ií]ve\w*)\b/i;
const HOUR = 3600000;
const DEBOUNCE_MS = 3000; // o que chegar enquanto o Muse acorda ainda entra na mesma leitura
const WAITED_MS = 15000; // depois disso, "digitando" só aumentaria a espera
const STALE_MS = 24 * HOUR;
const MANUAL_PAUSE_MS = 2 * HOUR;
const MAX_ROUNDS_PER_HOUR = 60; // uma por minuto durante uma hora: só robô mantém esse ritmo
const MAX_STRANGERS = 30;
const SIMULATED = 'simulado@multbot'; // conversa de teste: passa por tudo, mas nada vai ao WhatsApp
const WILL_CONFIRM = 'Vou confirmar essa informação com a equipe e já te respondo, tudo bem?';
const DEFAULT_AWAY = 'Olá! No momento estamos fechados. Abrimos {abertura} e respondemos você assim que chegarmos.';
// Documentos que vale guardar por uns dias; o resto entra na conversa só pelo nome.
const DOCUMENTS = new Set(['pdf', 'txt', 'csv', 'docx', 'xlsx', 'jpg', 'jpeg', 'png', 'mp3', 'ogg', 'm4a', 'mp4']);

const buffers = new Map(); // conversa -> mensagens aguardando o contato terminar de digitar
const strangers = new Map(); // bot -> quem escreveu sem estar autorizado: só nome e hora, só na memória
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * O WhatsApp passou a identificar contatos por um código (@lid). Quando dá para saber o número real,
 * ele é usado, para o contato não aparecer duplicado.
 */
async function resolveChatId(sock, key) {
    const { remoteJid, remoteJidAlt } = key;
    if (!remoteJid.endsWith('@lid')) return remoteJid.replace(/:\d+(?=@)/, '');
    if (remoteJidAlt?.endsWith('@s.whatsapp.net')) return remoteJidAlt.replace(/:\d+(?=@)/, '');
    const known = await Promise.resolve(sock?.signalRepository?.lidMapping?.getPNForLID?.(remoteJid)).catch(() => null);
    return (known || remoteJid).replace(/:\d+(?=@)/, '');
}

const ownChat = (sock) => (sock?.user?.id ? `${sock.user.id.split(/[:@]/)[0]}@s.whatsapp.net` : null);

function unwrap(message) {
    const inner = message?.ephemeralMessage || message?.viewOnceMessage || message?.viewOnceMessageV2 || message?.documentWithCaptionMessage;
    return inner?.message ? unwrap(inner.message) : message || {};
}

function extractText(message) {
    const m = unwrap(message);
    return (
        m.conversation ||
        m.extendedTextMessage?.text ||
        m.imageMessage?.caption ||
        m.videoMessage?.caption ||
        m.documentMessage?.caption ||
        m.buttonsResponseMessage?.selectedDisplayText ||
        m.listResponseMessage?.title ||
        ''
    );
}

/** O que a pessoa mandou além do texto. O Muse ouve áudio e vê imagem; do resto, basta saber que chegou. */
function describeMedia(message) {
    const m = unwrap(message);
    if (m.audioMessage) {
        const { seconds, fileLength, waveform } = m.audioMessage;
        return { label: `[Áudio de ${seconds || '?'} s]`, extension: 'ogg', size: fileLength, seconds: seconds || null, waveform: mediaStore.packWaveform(waveform) };
    }
    if (m.imageMessage) return { label: '[Imagem]', extension: m.imageMessage.mimetype === 'image/png' ? 'png' : 'jpg', size: m.imageMessage.fileLength };
    if (m.stickerMessage) return { label: '[Figurinha]', extension: 'webp', size: m.stickerMessage.fileLength };
    if (m.videoMessage) return { label: '[Vídeo]', extension: 'mp4', size: m.videoMessage.fileLength, seconds: m.videoMessage.seconds || null };
    if (m.documentMessage) {
        const name = String(m.documentMessage.fileName || 'sem nome').replace(/[[\]\n]/g, ' ').slice(0, 80);
        const extension = name.split('.').pop().toLowerCase();
        return { label: `[Arquivo: ${name}]`, extension: DOCUMENTS.has(extension) ? extension : null, size: m.documentMessage.fileLength };
    }
    if (m.locationMessage || m.liveLocationMessage) return { label: '[Localização]' };
    if (m.contactMessage || m.contactsArrayMessage) return { label: '[Contato]' };
    return null;
}

/** Texto da mensagem e o arquivo que veio junto. Devolve null quando não há o que responder. */
async function readContent(sock, msg) {
    const text = extractText(msg.message);
    const media = describeMedia(msg.message);
    if (!media) return text ? { text } : null;
    const file = media.extension && (await mediaStore.save(sock, msg, media));
    return { text: [media.label, text].filter(Boolean).join(' '), media: file || null, waveform: media.waveform, seconds: media.seconds, only: !text };
}

/**
 * Esta conversa faz parte do atendimento? Fora disso, nada é respondido nem gravado: pode ser assunto particular.
 * Sem uma escolha do dono, a resposta é não. Quem recebeu um disparo entra, se o dono pediu.
 */
function covers(config, chatId, lead) {
    if (chatId === SIMULATED) return true;
    if (isGroup(chatId)) return config.audience === 'all' && !!config.allowGroups;
    const contact = chatId.split('@')[0];
    const listed = (list) => chatId.endsWith('@s.whatsapp.net') && (list || []).some((phone) => samePhone(phone, contact));
    if (listed(config.blocked)) return false;
    return config.audience === 'all' || !!lead?.allowed || listed(config.authorized);
}

const isGroup = (chatId) => chatId.endsWith('@g.us');
const numberOf = (jid) => String(jid || '').split(/[:@]/)[0];
/** Em grupo, o Muse só entra quando chamam: marcaram o número dele ou responderam a uma mensagem dele. */
function calledInGroup(sock, message) {
    const context = Object.values(unwrap(message)).find((part) => part?.contextInfo)?.contextInfo;
    const own = [sock?.user?.id, sock?.user?.lid].filter(Boolean).map(numberOf);
    return [...(context?.mentionedJid || []), context?.participant].some((jid) => jid && own.includes(numberOf(jid)));
}

const groupNames = new Map();
/** O grupo aparece pelo nome dele, e não pelo de quem escreveu por último. */
async function contactName(sock, chatId, pushName) {
    if (!isGroup(chatId)) return pushName || numberOf(chatId);
    if (!groupNames.has(chatId)) groupNames.set(chatId, (await Promise.resolve(sock.groupMetadata?.(chatId)).catch(() => null))?.subject || 'Grupo');
    return groupNames.get(chatId);
}

/** O Muse responde esta conversa agora? */
const attends = (config, chatId, lead) => chatId === SIMULATED || (isOn(config) && covers(config, chatId, lead));

/** Guarda quem ficou de fora, para o dono autorizar com um clique em vez de digitar o número. */
function noteStranger(config, chatId, name, at) {
    if (!chatId.endsWith('@s.whatsapp.net') || (config.blocked || []).some((phone) => samePhone(phone, chatId.split('@')[0]))) return;
    const seen = strangers.get(config.id) || new Map();
    seen.delete(chatId);
    seen.set(chatId, { name: name || '', at });
    if (seen.size > MAX_STRANGERS) seen.delete(seen.keys().next().value);
    strangers.set(config.id, seen);
    pulse.bump();
}

const listStrangers = (config) =>
    [...(strangers.get(config.id) || [])]
        .filter(([chatId]) => !covers(config, chatId))
        .map(([chatId, info]) => ({ phone: chatId.split('@')[0], ...info }))
        .reverse();

/** Resposta digitada pelo dono no celular: entra no histórico e tira o Muse desta conversa por um tempo. */
async function handleManualReply(sock, msg, config) {
    const media = describeMedia(msg.message);
    const text = [media?.label, extractText(msg.message)].filter(Boolean).join(' ');
    if (!text) return;
    const chatId = await resolveChatId(sock, msg.key);
    if (chatId === ownChat(sock) || isGroup(chatId)) return; // em grupo, o dono fala por ele mesmo
    const lead = await crmService.getLead(config.id, chatId);
    if (!lead && !covers(config, chatId)) return;
    if (await chatHistory.has(config.id, msg.key.id)) return;
    const at = sentAt(msg);
    clearBuffer(config.id, chatId);
    const file = media?.extension && (await mediaStore.save(sock, msg, media));
    if (!lead) await crmService.trackInteraction(config.id, chatId, '');
    await chatHistory.addMessage(config.id, chatId, 'assistant', text, {
        at, waId: msg.key.id, author: 'dono', media: file || null, waveform: media?.waveform, seconds: media?.seconds
    });
    await crmService.setBotPaused(config.id, chatId, true, { until: manualPause(config, at) });
}

/** Quanto tempo o Muse fica fora depois que o dono escreve. 0: até alguém religar. */
function manualPause(config, from = Date.now()) {
    const hours = config.manualPauseHours;
    const pause = hours === undefined ? MANUAL_PAUSE_MS : hours * HOUR;
    return pause ? from + pause : null;
}

function clearBuffer(sessionId, chatId) {
    const key = `${sessionId}:${chatId}`;
    clearTimeout(buffers.get(key)?.timer);
    buffers.delete(key);
}

/** Alguma mensagem recém-chegada ainda espera a pessoa terminar de digitar? */
const isSettling = () => buffers.size > 0;

async function handleMessage(sock, msg, config, getConfig = () => config) {
    const chatId = await resolveChatId(sock, msg.key);
    const at = sentAt(msg);
    const said = extractText(msg.message);

    // "PARAR" vale para quem recebeu um disparo, mesmo que o Muse não atenda essa pessoa.
    const farewell = await campaignService.exit(config.id, chatId, said);
    if (farewell) {
        if (await crmService.getLead(config.id, chatId)) await chatHistory.addMessage(config.id, chatId, 'user', said, { at, waId: msg.key.id });
        await sock.sendMessage(chatId, { text: farewell });
        return;
    }

    let known = await crmService.getLead(config.id, chatId);
    const answered = chatId !== SIMULATED && (await campaignService.replied(config.id, chatId));
    if (answered && known && !covers(config, chatId, known)) {
        // O dono escreveu primeiro, então a resposta é assunto do negócio: fica no painel, esperando por ele.
        await db.run('UPDATE leads SET allowed = 1, bot_paused = 1, paused_until = NULL WHERE id = ?', [known.id]);
        known = await crmService.getLead(config.id, chatId);
    }
    if (!covers(config, chatId, known)) return noteStranger(config, chatId, msg.pushName, at);
    if (isGroup(chatId) && !calledInGroup(sock, msg.message)) return; // conversa dos outros: nem responde nem grava
    if (await chatHistory.has(config.id, msg.key.id)) return;

    const content = await readContent(sock, msg);
    if (!content) return;
    const text = isGroup(chatId) ? `${msg.pushName || 'Alguém'}: ${content.text}` : content.text;

    // O contato precisa existir antes de qualquer consulta.
    const lead = await crmService.trackInteraction(config.id, chatId, await contactName(sock, chatId, msg.pushName));
    await chatHistory.addMessage(config.id, chatId, 'user', text, { at, waId: msg.key.id, media: content.media, waveform: content.waveform, seconds: content.seconds });
    await followupService.cancelRecovery(config.id, chatId);

    if (config.webhookEnabled && config.webhookUrl) {
        await webhookDispatcher.dispatch(
            config.webhookUrl,
            {
                sessionId: config.id,
                event: 'message_received',
                data: {
                    id: msg.key.id,
                    from: chatId,
                    text,
                    isGroup: isGroup(chatId),
                    senderName: msg.pushName || 'Desconhecido',
                    timestamp: Math.floor(at / 1000),
                    type: content.media?.endsWith('.ogg') ? 'audio' : 'text'
                }
            },
            config.apiExternalKey
        );
    }

    if (chatId !== SIMULATED) {
        await linkService.match(config.id, chatId, said, !known);
        const thanks = await ratingService.answer(config.id, chatId, said, lead.name);
        if (thanks) {
            const sent = await sock.sendMessage(chatId, { text: thanks });
            await chatHistory.addMessage(config.id, chatId, 'assistant', thanks, { waId: sent?.key?.id });
            return;
        }
    }
    if (!isOn(config) && chatId !== SIMULATED) return; // o dono está atendendo: a mensagem fica no painel, sem resposta automática

    await followupService.checkAndEnroll(config.id, 'KEYWORD', text, lead.id, chatId);
    publish('message', config.id, chatId, { message: text });

    if (Date.now() - at > STALE_MS) {
        // A máquina ficou desligada por mais de um dia: responder agora pode soar estranho, então o dono decide.
        await db.run('UPDATE leads SET needs_human_since = COALESCE(needs_human_since, ?) WHERE id = ?', [at, lead.id]);
        return;
    }
    if (lead.bot_paused) {
        if (!lead.paused_until || lead.paused_until > at) return;
        await crmService.setBotPaused(config.id, chatId, false); // o dono saiu da conversa há um bom tempo
    }

    // Junta mensagens enviadas em sequência ("oi" / "tudo bem?" / "quanto custa?") em uma só resposta.
    const key = `${config.id}:${chatId}`;
    const buffer = buffers.get(key) || { texts: [] };
    buffer.texts.push(text);
    clearTimeout(buffer.timer);
    buffer.timer = setTimeout(async () => {
        buffers.delete(key);
        try {
            const current = getConfig();
            if (!current || !attends(current, chatId, await crmService.getLead(config.id, chatId))) return;
            await respond({ sock, chatId, text: buffer.texts.join('\n'), pushName: msg.pushName, config: current });
        } catch (err) {
            console.error('[Atendimento] Erro ao responder:', err.message);
        }
    }, config.debounceMs ?? DEBOUNCE_MS);
    buffers.set(key, buffer);
}

/** Decide se a conversa segue para o Muse: expediente e robô do outro lado. */
async function respond({ sock, chatId, text, pushName, config }) {
    const lead = await crmService.getLead(config.id, chatId);
    if (!lead || lead.bot_paused) return;

    if (config.hours?.enabled && config.hours.mode === 'message' && !isOpen(config.hours)) {
        // Um aviso por período fechado; resumeAfterHours responde as mensagens quando abrir.
        if (lead.away_sent_at) return;
        const next = nextOpening(config.hours);
        const notice = (config.hours.message || DEFAULT_AWAY).replaceAll('{abertura}', next ? describeMoment(next) : 'em breve');
        await db.run('UPDATE leads SET away_sent_at = ? WHERE id = ?', [Date.now(), lead.id]);
        const sent = await sock.sendMessage(chatId, { text: notice });
        await chatHistory.addMessage(config.id, chatId, 'assistant', notice, { waId: sent?.key?.id });
        return;
    }
    if (lead.away_sent_at) {
        // Abriu: uma resposta só para tudo que chegou com a empresa fechada. Limpo antes, para um erro não repetir a mensagem a cada ciclo.
        const { changes } = await db.run('UPDATE leads SET away_sent_at = NULL WHERE id = ? AND away_sent_at IS NOT NULL', [lead.id]);
        if (!changes) return;
        const waiting = await db.all("SELECT content FROM messages WHERE session_id = ? AND chat_id = ? AND role = 'user' AND timestamp > ? ORDER BY timestamp, id", [
            config.id, chatId, lead.away_sent_at - 120000
        ]);
        text = waiting.map((m) => m.content).join('\n');
    }
    if (!text) return;

    const stop = config.guardrails !== false && !isGroup(chatId) && (await runawayReason(config.id, chatId, lead.bot_resumed_at));
    if (stop) {
        await crmService.setBotPaused(config.id, chatId, true);
        await learningService.log(config.id, chatId, 'robot');
        await notificationService.create(config.id, 'system', `Tirei o Muse da conversa com ${lead.name || chatId.split('@')[0]}: ${stop}`, chatId);
        return;
    }

    if (config.catalogEnabled) {
        const say = async (message) => {
            const sent = await sock.sendMessage(chatId, { text: message });
            await chatHistory.addMessage(config.id, chatId, 'assistant', message, { waId: sent?.key?.id });
        };
        try {
            if (await catalogHandler.handle({ chatId, userMessage: text, pushName, config, say })) {
                return await agentQueue.close(config.id, chatId); // já respondido: não volta para o Muse
            }
        } catch (err) {
            console.error('[Catálogo]', err.message);
        }
    }
    await agentQueue.open(config.id, chatId);
}

/** Dois robôs conversando gastam a cota e podem bloquear o número. A contagem recomeça quando alguém religa o Muse. */
async function runawayReason(sessionId, chatId, resumedAt) {
    const since = Math.max(Date.now() - HOUR, resumedAt || 0);
    const rows = await db.all('SELECT role, content FROM messages WHERE session_id = ? AND chat_id = ? AND timestamp > ? AND source IS NULL ORDER BY timestamp, id', [
        sessionId, chatId, since
    ]);
    const rounds = rows.filter((m, i) => m.role === 'assistant' && rows[i - 1]?.role === 'user').length;
    if (rounds >= MAX_ROUNDS_PER_HOUR) return `mais de ${MAX_ROUNDS_PER_HOUR} respostas em uma hora.`;
    // Uma resposta antes: na primeira mensagem ainda não há conversa entre robôs.
    if (rounds && guardrails.looksLikeRobot(rows.filter((m) => m.role === 'user').slice(-12).map((m) => m.content))) {
        return 'o outro lado parece ser um atendimento automático.';
    }
    return null;
}

/** Responde quem escreveu com a empresa fechada. Poucos por ciclo, para não sair tudo de uma vez. */
async function resumeAfterHours(sessionManager) {
    for (const [sessionId, { config, connection }] of sessionManager.sessions) {
        const away = config.hours?.enabled && config.hours.mode === 'message';
        if (!isOn(config) || !connection.isConnected || (away && !isOpen(config.hours))) continue;
        // Uma pessoa assumiu a conversa: não é mais preciso retomar.
        await db.run('UPDATE leads SET away_sent_at = NULL WHERE session_id = ? AND away_sent_at IS NOT NULL AND bot_paused = 1', [sessionId]);
        const leads = await db.all('SELECT chat_id, name FROM leads WHERE session_id = ? AND away_sent_at IS NOT NULL ORDER BY away_sent_at LIMIT 5', [sessionId]);
        for (const lead of leads) {
            // Acabou de escrever de novo: a resposta normal, em segundos, já junta o que estava pendente.
            if (buffers.has(`${sessionId}:${lead.chat_id}`)) continue;
            await respond({ sock: connection.getSocket(), chatId: lead.chat_id, text: '', pushName: lead.name, config }).catch((err) =>
                console.error('[Atendimento] Erro ao retomar:', err.message)
            );
        }
    }
}

/** O que a resposta citou sem respaldo no catálogo, na base ou no que o dono escreveu. Vazio: pode enviar. */
function review(config, text, evidence) {
    if (config.guardrails === false) return [];
    return guardrails.leaksInternals(text) ? ['instruções internas do sistema'] : guardrails.unbackedOffers(text, evidence);
}

/** Tudo que o Muse precisa saber: instruções, histórico e o material que autoriza cada preço citado. */
async function prepare(config, chatId, text, task = '') {
    const about = `${text}\n${task}`;
    const [history, products, columns, sequences, slots, notes, order, appointments] = await Promise.all([
        chatHistory.getHistory(config.id, chatId, 14),
        config.catalogEnabled ? catalogService.getAvailableProducts(config.id) : [],
        config.crmActive === false ? [] : crmService.getColumns(config.id),
        followupService.getManualSequences(config.id),
        config.schedulingEnabled && (SCHEDULING_TRIGGERS.test(about) || text.includes('[Áudio de')) ? schedulingService.describeNextSlots(config.id, 7, config.serviceMinutes) : '',
        notesService.list(config.id, chatId, 15),
        config.catalogEnabled ? orderService.getActiveOrder(config.id, chatId) : null,
        schedulingService.upcoming(config.id, chatId)
    ]);
    const knowledge = knowledgeBase.getRelevantContext(config.id, about);
    const by = (role) => history.filter((m) => m.role === role).map((m) => [m.content, m.transcript].filter(Boolean).join(' '));
    const previous = by('assistant');
    return {
        prompt: buildSystemPrompt(config, {
            knowledge,
            notes: notesService.format(notes),
            products,
            columns,
            sequences,
            slots,
            appointments,
            needsHuman: HUMAN_TRIGGERS.test(text)
        }),
        history,
        previous,
        ids: [...products, ...columns, ...sequences].map((item) => item.id),
        evidence: {
            // O que o contato escreve não autoriza preço ("você disse R$ 10"), nem o que o Muse anotou sobre ele.
            sources: [
                config.systemPrompt, config.knowledgeText, config.objective, config.restrictions, knowledge, task, ...previous,
                ...notes.filter((n) => n.author === 'human').map((n) => n.content)
            ].filter(Boolean),
            products,
            extra: order ? [order.total, order.delivery_fee, ...order.items.flatMap((i) => [i.unit_price, i.unit_price * i.quantity])] : [],
            said: [...by('user'), text].join('\n')
        }
    };
}

/** Executa os comandos da resposta e envia o texto, um parágrafo por mensagem. exact: o dono conferiu, então sai como está. */
async function deliver({ sock, chatId, text, pushName, config, response, previous, ids, media = [], author = 'muse', exact = false }) {
    const save = (content, sent, extra = {}) => chatHistory.addMessage(config.id, chatId, 'assistant', content, { author, waId: sent?.key?.id, ...extra });
    const say = async (message) => save(message, await sock.sendMessage(chatId, { text: message }), { author: 'sistema' });
    const notices = await executeCommands(response.commands, { sock, chatId, pushName, config, say });
    const visible = config.guardrails === false ? response.text : guardrails.stripIds(response.text, ids);
    let paragraphs = visible.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    if (config.guardrails !== false && !exact) paragraphs = guardrails.dropRepeated(paragraphs, previous);
    // Com áudio de voz, o texto é o que foi falado: fica no histórico, mas não é enviado de novo por escrito.
    const voice = media.find((item) => item.kind === 'voice');
    if (voice) paragraphs = [];
    // Um texto só e um arquivo só: vai como legenda.
    const caption = !voice && media.length === 1 && paragraphs.length === 1 && paragraphs[0].length <= 900 && files.canCaption(media[0]) ? paragraphs.shift() : '';
    paragraphs.push(...notices); // avisos do sistema ("horário ocupado") saem sempre, mesmo repetidos
    // O Muse prometeu verificar algo: alguém precisa ficar sabendo.
    if (!response.commands.some((c) => c.name === 'UNKNOWN') && response.text !== WILL_CONFIRM && guardrails.admitsUnknown(visible)) {
        await learningService.recordGap(config.id, chatId, text);
    }

    let sentParts = 0;
    const send = async (content) => {
        try {
            const sent = await sock.sendMessage(chatId, content);
            sentParts++;
            return sent;
        } catch (err) {
            throw Object.assign(err, { sentParts });
        }
    };
    const last = await db.get("SELECT MAX(timestamp) AS at FROM messages WHERE session_id = ? AND chat_id = ? AND role = 'user'", [config.id, chatId]);
    const longest = last?.at && Date.now() - last.at > WAITED_MS ? 1200 : 5000;
    const signed = (body) => (config.signature ? `*${config.signature}*\n${body}` : body);
    for (const [i, paragraph] of paragraphs.entries()) {
        const typing = Math.min(Math.max(paragraph.length * 40, 800), longest) + Math.random() * 400;
        await sock.sendPresenceUpdate('composing', chatId).catch(() => {});
        await sleep(config.typingDelay === false ? 0 : typing);
        await save(paragraph, await send({ text: i === 0 ? signed(paragraph) : paragraph }));
    }
    for (const item of media) {
        await sock.sendPresenceUpdate(item.kind === 'voice' ? 'recording' : 'composing', chatId).catch(() => {});
        await sleep(config.typingDelay === false ? 0 : Math.min(1500, longest));
        const sent = await send(files.payload(item, caption && signed(caption)));
        await save(files.describe(item, item.kind === 'voice' ? visible : caption), sent, { media: item.file, waveform: item.waveform, seconds: item.seconds });
    }
    await sock.sendPresenceUpdate('paused', chatId).catch(() => {});

    // Se o próprio Muse já chamou uma pessoa (PAUSE_BOT), não avisa duas vezes.
    const handedOver = HUMAN_TRIGGERS.test(text) && !response.commands.some((c) => c.name === 'PAUSE_BOT');
    if (handedOver) {
        await crmService.setBotPaused(config.id, chatId, true, { waiting: true });
        await learningService.log(config.id, chatId, 'handoff');
        publish('human_requested', config.id, chatId, { reason: text });
        await notificationService.create(config.id, 'human_request', `${pushName || 'Um contato'} pediu para falar com uma pessoa.`, chatId);
    }

    await db.run('UPDATE leads SET needs_human_since = NULL WHERE session_id = ? AND chat_id = ? AND COALESCE(bot_paused, 0) = 0', [config.id, chatId]);
    return { parts: sentParts, handedOver };
}

module.exports = {
    handleMessage, handleManualReply, manualPause, resumeAfterHours, resolveChatId, ownChat, extractText, covers, attends, listStrangers,
    prepare, review, deliver, isSettling, SIMULATED, WILL_CONFIRM, HUMAN_TRIGGERS
};
