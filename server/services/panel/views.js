/** O que cada tela do painel mostra. Só leitura: quem muda alguma coisa é operations.js. */
const fs = require('fs');
const path = require('path');
const db = require('../../db/database');
const files = require('../agent/files');
const campaignService = require('../campaignService');
const catalogService = require('../catalogService');
const chatService = require('../chatService');
const crmService = require('../crmService');
const automationService = require('../automationService');
const followupService = require('../followupService');
const knowledgeBase = require('../knowledgeBase');
const learningService = require('../learningService');
const linkService = require('../linkService');
const mediaStore = require('../mediaStore');
const notesService = require('../notesService');
const notificationService = require('../notificationService');
const orderService = require('../orderService');
const pacingService = require('../pacingService');
const quickReplyService = require('../quickReplyService');
const radarService = require('../radarService');
const reportService = require('../reportService');
const schedulingService = require('../schedulingService');
const scheduledService = require('../scheduledService');
const setupService = require('../setupService');
const prospectService = require('../prospectService');
const backupService = require('../backupService');
const handler = require('../baileys/messageHandler');
const { isOn, isOpen, nextOpening } = require('../../utils/schedule');
const { fold } = require('../../utils/text');
const { DATA_DIR, VERSION } = require('../../config');

const { SIMULATED } = handler;
const { OUTSIDE } = crmService;
const DAY = 86400000;
const PAGE = 40;
const phoneOf = (chatId) => (chatId.endsWith('@s.whatsapp.net') ? chatId.split('@')[0] : '');
const parseTags = (raw) => JSON.parse(raw || '[]');
const isGroup = (chatId) => chatId.endsWith('@g.us');
const like = (text) => `%${fold(text).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

const UNREAD = `(SELECT COUNT(*) FROM messages m WHERE m.session_id = l.session_id AND m.chat_id = l.chat_id AND m.role = 'user' AND m.timestamp > MAX(COALESCE(l.seen_at, 0),
    COALESCE((SELECT MAX(o.timestamp) FROM messages o WHERE o.session_id = l.session_id AND o.chat_id = l.chat_id AND o.role = 'assistant' AND o.author IN ('dono', 'muse') AND o.source IS NULL), 0)))`;
const RECENT = 60 * DAY; // mensagem não lida mais velha que isto já não é novidade

/** O que toda tela precisa: conexão, Muse, avisos, etapas e etiquetas. */
async function base(bridge, now = Date.now()) {
    const { config, connection } = bridge.main();
    const id = config.id;
    const [items, stages, tags, quick, notifications, tasks, counts, links, contacts, template] = [
        await bridge.queueItems(),
        await crmService.getColumns(id),
        await crmService.getAllTags(id),
        await quickReplyService.list(id),
        await notificationService.getUnread(id),
        await notificationService.getTasks(id),
        await db.get(
            `SELECT COALESCE(SUM(${radarService.needs(now)}), 0) AS precisa, COALESCE(SUM(l.last_update > ? AND ${UNREAD} > 0), 0) AS naoLidas FROM leads l
             WHERE l.session_id = ? AND l.last_message_from IS NOT NULL AND l.chat_id != '${SIMULATED}'`,
            [now - RECENT, id]
        ),
        await db.get('SELECT COUNT(*) AS n FROM disparos WHERE session_id = ? AND kind IS NULL AND status = ?', [id, 'rodando']),
        await db.get(`SELECT COUNT(*) AS n FROM leads WHERE session_id = ? AND chat_id != '${SIMULATED}'`, [id]),
        setupService.TEMPLATES.find((t) => t.id === config.businessKind)
    ];
    const phone = connection.sock?.user?.id?.split(/[:@]/)[0] || null;
    const closed = config.hours?.enabled && !isOpen(config.hours, new Date(now));
    return {
        versao: VERSION,
        agora: now,
        marca: { nome: config.businessName || '', dono: config.ownerName || '', cor: config.brandColor || 0, ramo: config.businessKind || '', assinatura: config.signature || '' },
        conexao: {
            conectado: connection.isConnected, pareado: connection.paired, qr: connection.qrCode, ocupado: connection.isBusy, codigo: connection.pairing?.code || null,
            erro: connection.lastError || null, telefone: phone, desde: connection.connectedAt || null
        },
        muse: {
            respondendo: isOn(config, now), ligado: !!config.active, ate: config.pausedUntil > now ? config.pausedUntil : null, modo: config.agentMode === 'approve' ? 'aprovar' : 'direto',
            publico: config.audience === 'all' ? 'todos' : 'lista', autorizados: (config.authorized || []).length, acordado: bridge.awake(now), visto: bridge.lastSeen.gancho, resposta: bridge.lastSeen.resposta,
            fechado: closed ? nextOpening(config.hours, new Date(now)) || true : null
        },
        fila: items.map(({ chat, ref, nome, desde, escrevendo, parado, rascunho, pedido }) => ({ chat, ref, nome, desde, escrevendo, parado, rascunho: rascunho !== null, pedido: !!pedido })),
        contagens: { precisa: counts.precisa, naoLidas: counts.naoLidas, disparos: links.n, contatos: contacts.n, tarefas: tasks.filter((t) => t.due_date <= now).length },
        avisos: notifications.map((n) => ({ id: n.id, tipo: n.type, texto: n.message, chat: n.chat_id, em: n.created_at })),
        etapas: stages.map((s) => ({ id: s.id, nome: s.title, tipo: s.kind })),
        // As que ainda não estão em nenhum contato também aparecem: a pessoa acabou de criar.
        etiquetas: [...tags, ...Object.keys(config.tagColors || {}).filter((name) => !tags.some((t) => t.name === name)).map((name) => ({ name, total: 0 }))].map((t) => ({ nome: t.name, total: t.total, cor: config.tagColors?.[t.name] ?? null })),
        rapidas: quick.map((r) => ({ id: r.id, titulo: r.title, texto: r.content, usos: r.usage_count })),
        agendaLigada: !!config.schedulingEnabled,
        catalogoLigado: !!config.catalogEnabled,
        pronto: !!config.setupDone,
        modelo: template?.id || null,
        passos: {
            conectar: connection.paired,
            negocio: !!config.businessKind || !!config.knowledgeText,
            publico: config.audience === 'all' || !!config.authorized?.length,
            testar: !!(await db.get('SELECT 1 FROM messages WHERE session_id = ? AND chat_id = ? AND role = ? LIMIT 1', [id, SIMULATED, 'assistant'])) || contacts.n > 0,
            gancho: bridge.awake(now)
        }
    };
}

const message = (m) => ({
    id: m.id, de: m.role === 'user' ? 'contato' : m.author || 'muse', texto: m.content, em: m.timestamp, recibo: m.role === 'user' ? null : m.status, transcricao: m.transcript || null,
    midia: m.media ? { tipo: kindOf(m.media), nome: path.basename(m.media), disponivel: mediaStore.exists(m.media), onda: m.waveform || null, segundos: m.seconds || null } : null
});
function kindOf(file) {
    const ext = path.extname(file).slice(1).toLowerCase();
    if (['ogg', 'mp3', 'm4a', 'wav', 'opus', 'aac'].includes(ext)) return 'audio';
    if (['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext)) return 'imagem';
    return ext === 'mp4' ? 'video' : 'arquivo';
}

const row = (l) => ({
    chat: l.chat_id, nome: l.name || '', telefone: phoneOf(l.chat_id), grupo: isGroup(l.chat_id), etapa: l.status === OUTSIDE ? null : l.status, etiquetas: parseTags(l.tags), valor: l.value,
    interesse: l.temperature || 'cold', pausado: !!l.bot_paused, ate: l.bot_paused ? l.paused_until : null, saiu: !!l.opted_out, em: l.last_update
});

// --- TELAS ---

const screens = {
    async inicio(bridge, id, _, now) {
        const [dia, numeros, radar, items, agenda, tarefas, disparos] = [
            await reportService.wave(id, now),
            await reportService.today(id, now),
            await radarService.list(id, now),
            await bridge.queueItems(),
            await schedulingService.getAppointments(id, now - 3600000, new Date(now).setHours(24, 0, 0, 0)),
            await notificationService.getTasks(id),
            await campaignService.overview(id, 20)
        ];
        const drafts = items.filter((i) => i.rascunho !== null && i.chat !== SIMULATED);
        const others = radar.filter((r) => !drafts.some((d) => d.chat === r.chat_id));
        const card = (r) => ({
            chat: r.chat_id, nome: r.name || phoneOf(r.chat_id), motivo: r.reasons[0].type, texto: r.reasons[0].text, ultima: (r.last_message || '').slice(0, 160), desde: r.waitingSince || r.last_at
        });
        return {
            dia,
            ...numeros,
            rascunhos: drafts,
            precisa: others.filter((r) => r.needs).slice(0, 12).map(card),
            // Ninguém espera por resposta, mas o dono pode querer agir. Lembrete vencido já aparece na lista de lembretes.
            olhar: others.filter((r) => !r.needs && r.reasons[0].type !== 'task').slice(0, 6).map(card),
            agenda: agenda.filter((a) => a.status !== 'cancelled').slice(0, 8).map(appointment),
            tarefas: tarefas.filter((t) => t.due_date < new Date(now).setHours(24, 0, 0, 0)).slice(0, 8).map(task),
            disparo: disparos.campanhas.find((c) => c.status === 'rodando') || disparos.campanhas.find((c) => c.status === 'agendado') || null
        };
    },

    async conversas(bridge, id, view, now) {
        const where = ['l.session_id = ?', 'l.last_message_from IS NOT NULL', `l.chat_id != '${SIMULATED}'`];
        const params = [id];
        const add = (sql, ...values) => where.push(sql) && params.push(...values);
        const needs = radarService.needs(now);
        if (view.filtro === 'precisa') add(needs);
        if (view.filtro === 'naoLidas') add(`l.last_update > ? AND ${UNREAD} > 0`, now - RECENT);
        if (view.filtro === 'minhas') add('l.bot_paused = 1');
        if (view.etiqueta) add('EXISTS (SELECT 1 FROM json_each(l.tags) WHERE value = ?)', String(view.etiqueta));
        if (view.etapa) add('l.status = ?', String(view.etapa));
        if (view.busca) {
            const digits = String(view.busca).replace(/\D/g, '');
            const term = like(view.busca);
            add(
                `(plano(l.name) LIKE ? ESCAPE '\\' ${digits.length >= 3 ? 'OR l.chat_id LIKE ?' : ''} OR EXISTS (SELECT 1 FROM messages b WHERE b.session_id = l.session_id AND b.chat_id = l.chat_id AND plano(b.content) LIKE ? ESCAPE '\\'))`,
                term, ...(digits.length >= 3 ? [`%${digits}%`] : []), term
            );
        }
        const limit = Math.min(Math.max(Number(view.quantas) || PAGE, PAGE), 400);
        const rows = await db.all(
            `SELECT l.*, ${UNREAD} AS unread, ${needs} AS needs, m.content, m.role, m.author, m.timestamp AS at, m.status AS receipt, m.transcript, m.media FROM leads l
             LEFT JOIN messages m ON m.id = (SELECT x.id FROM messages x WHERE x.session_id = l.session_id AND x.chat_id = l.chat_id ORDER BY x.timestamp DESC, x.id DESC LIMIT 1)
             WHERE ${where.join(' AND ')} ORDER BY COALESCE(m.timestamp, l.last_update) DESC LIMIT ${limit + 1}`,
            params
        );
        const items = await bridge.queueItems();
        const list = rows.slice(0, limit).map((l) => {
            const item = items.find((i) => i.chat === l.chat_id);
            return {
                ...row(l), em: l.at || l.last_update, naoLidas: l.unread, precisa: !!l.needs, fila: !item ? null : item.rascunho !== null ? 'rascunho' : item.escrevendo ? 'escrevendo' : item.parado ? null : 'esperando',
                ultima: { de: l.role === 'user' ? 'contato' : l.author || 'muse', texto: (l.transcript || l.content || '').slice(0, 140), recibo: l.role === 'user' ? null : l.receipt, midia: l.media ? kindOf(l.media) : null }
            };
        });
        return { lista: list, mais: rows.length > limit, aberta: view.conversa ? await conversation(bridge, id, String(view.conversa), view, items, now) : null };
    },

    async contatos(_, id, view) {
        const where = ['session_id = ?', `chat_id != '${SIMULATED}'`];
        const params = [id];
        const add = (sql, ...values) => where.push(sql) && params.push(...values);
        if (view.etiqueta) add('EXISTS (SELECT 1 FROM json_each(leads.tags) WHERE value = ?)', String(view.etiqueta));
        if (view.etapa) add('status = ?', String(view.etapa));
        if (view.filtro === 'saiu') add('opted_out = 1');
        if (view.filtro === 'grupos') add("chat_id LIKE '%@g.us'");
        if (view.busca) {
            const digits = String(view.busca).replace(/\D/g, '');
            add(`(plano(name) LIKE ? ESCAPE '\\' OR lower(COALESCE(email, '')) LIKE ? ${digits.length >= 3 ? 'OR chat_id LIKE ?' : ''})`, like(view.busca), `%${String(view.busca).toLowerCase()}%`, ...(digits.length >= 3 ? [`%${digits}%`] : []));
        }
        const order = { nome: 'plano(name)', valor: 'value DESC', novo: 'created_at DESC' }[view.ordem] || 'last_update DESC';
        const page = Math.max(0, Math.floor(Number(view.pagina)) || 0);
        const { total } = await db.get(`SELECT COUNT(*) AS total FROM leads WHERE ${where.join(' AND ')}`, params);
        const rows = await db.all(`SELECT * FROM leads WHERE ${where.join(' AND ')} ORDER BY ${order}, rowid LIMIT 50 OFFSET ?`, [...params, page * 50]);
        return { total, pagina: page, lista: rows.map((l) => ({ ...row(l), email: l.email || '', criado: l.created_at })) };
    },

    async funil(_, id, view) {
        const stages = await crmService.getColumns(id);
        const term = view.busca ? like(view.busca) : null;
        const out = [];
        for (const s of stages) {
            const where = `l.session_id = ? AND l.status = ? AND l.chat_id != '${SIMULATED}'${term ? " AND plano(l.name) LIKE ? ESCAPE '\\'" : ''}`;
            const params = [id, s.id, ...(term ? [term] : [])];
            const { total, soma } = await db.get(`SELECT COUNT(*) AS total, COALESCE(SUM(l.value), 0) AS soma FROM leads l WHERE ${where}`, params);
            const rows = await db.all(
                `SELECT l.*, (SELECT MAX(e.created_at) FROM stage_events e WHERE e.session_id = l.session_id AND e.chat_id = l.chat_id AND e.to_stage = l.status) AS entered
                 FROM leads l WHERE ${where} ORDER BY l.last_update DESC LIMIT 60`,
                params
            );
            out.push({ id: s.id, nome: s.title, tipo: s.kind, total, soma, contatos: rows.map((l) => ({ ...row(l), resumo: (l.summary || '').slice(0, 120), desde: l.entered })) });
        }
        return { etapas: out };
    },

    async agenda(bridge, id, view, now) {
        const { config } = bridge.main();
        const start = Number(view.semana) || now;
        const day = new Date(start);
        const monday = new Date(day.getFullYear(), day.getMonth(), day.getDate() - ((day.getDay() + 6) % 7)).getTime();
        const end = new Date(new Date(monday).setDate(new Date(monday).getDate() + 7)).getTime();
        const rows = await schedulingService.getAppointments(id, monday, end);
        return {
            inicio: monday, fim: end, compromissos: rows.map(appointment), expediente: await schedulingService.getAvailability(id), duracao: config.serviceMinutes || 60,
            lembretes: { enabled: false, hours: 24, text: '', ...config.reminders }, ligada: !!config.schedulingEnabled
        };
    },

    async disparos(bridge, id, view) {
        const overview = await campaignService.overview(id);
        const { config } = bridge.main();
        return {
            ...overview,
            ritmoDoNumero: await pacingService.status(id, config),
            biblioteca: files.library(),
            aberto: view.disparo ? { id: String(view.disparo), pagina: Number(view.pagina) || 0, contatos: await campaignService.detail(id, view.disparo, view.pagina, view.filtro) } : null
        };
    },

    prospeccao: (bridge, id, view) => prospectService.screen(id, view, bridge.main().config),

    async automacoes(bridge, id, _, now) {
        const rules = await automationService.list(id);
        return {
            regras: rules,
            execucoes: (await automationService.runs(id)).slice(0, 40),
            sequencias: await followupService.getSequences(id),
            links: await linkService.list(id, now - 30 * DAY),
            telefone: bridge.main().connection.sock?.user?.id?.split(/[:@]/)[0] || null
        };
    },

    async relatorios(_, id, view) {
        const days = [7, 30, 90].includes(Number(view.dias)) ? Number(view.dias) : 30;
        return { ...(await reportService.report(id, days)), analise: (await setupService.latest(id)).analisar };
    },

    async muse(bridge, id) {
        const { config } = bridge.main();
        const items = await bridge.queueItems();
        const test = await chatService.getChatMessages(id, SIMULATED, 30);
        const waiting = items.find((i) => i.chat === SIMULATED);
        return {
            config: settings(config),
            conhecimento: { documentos: knowledgeBase.getDocuments(id).filter((d) => d.name !== knowledgeBase.TAUGHT).map((d) => ({ nome: d.name, tamanho: d.size, em: d.date.getTime() })), biblioteca: files.library() },
            perguntas: (await learningService.list(id)).map((g) => ({ id: g.id, pergunta: g.question, resposta: g.answer || '', vezes: g.hits, contato: g.customer || null, chat: g.chat_id, aberta: g.status === 'open', em: g.updated_at })),
            produtos: (await catalogService.getProducts(id)).map((p) => ({ id: p.id, nome: p.name, descricao: p.description || '', preco: p.price, categoria: p.category || '', disponivel: !!p.is_available })),
            vozes: (config.voices || []).map(({ name, about, sample }) => ({ nome: name, sobre: about, amostra: !!sample })),
            vozProblema: config.voiceProblem || '',
            estranhos: handler.listStrangers(config).map((s) => ({ telefone: s.phone, nome: s.name, em: s.at })),
            teste: { mensagens: test.map(message), fila: !waiting ? null : waiting.rascunho !== null ? { ref: waiting.ref, rascunho: waiting.rascunho } : { ref: waiting.ref, escrevendo: waiting.escrevendo } },
            montagem: (await setupService.latest(id)).montar,
            modelos: setupService.TEMPLATES.map((t) => ({ id: t.id, nome: t.nome, instrucoes: t.instrucoes, perguntas: t.perguntas, etapas: t.etapas.map((e) => e.title), agenda: !!t.agenda, catalogo: !!t.catalogo }))
        };
    },

    async ajustes(bridge, id) {
        const { config } = bridge.main();
        const size = (file) => (fs.existsSync(file) ? fs.statSync(file).size : 0);
        const count = async (table) => (await db.get(`SELECT COUNT(*) AS n FROM ${table} WHERE session_id = ?`, [id])).n;
        const memory = process.memoryUsage().rss;
        return {
            config: settings(config),
            saude: {
                node: process.version, sistema: `${process.platform} ${process.arch}`, noAr: Math.round(process.uptime() * 1000), memoria: memory, banco: size(db.path) + size(`${db.path}-wal`), midia: mediaStore.usage(),
                mensagens: await count('messages'), contatos: await count('leads'), pasta: DATA_DIR, visto: bridge.lastSeen, vigilia: bridge.vigil.summary(), conversor: files.converter()
            },
            copias: backupService.list(),
            ritmo: await pacingService.status(id, config),
            entregas: await db.all('SELECT status, COUNT(*) AS n FROM webhook_queue GROUP BY status')
        };
    }
};

const appointment = (a) => ({
    id: a.id, chat: a.chat_id.includes('@') ? a.chat_id : null, nome: a.customer_name || 'Sem nome', telefone: a.customer_phone || '', servico: a.service_name, inicio: a.start_time, fim: a.end_time,
    situacao: a.status, notas: a.notes || '', endereco: a.address || '', lembrado: a.reminded_at || null
});
const task = (t) => ({ id: t.id, chat: t.chat_id, titulo: t.title, para: t.due_date });

/** A configuração que o painel pode ver e editar. A chave PIX aparece porque é o dono quem a escreve. */
function settings(config) {
    const keys = [
        'ownerName', 'businessName', 'businessKind', 'brandColor', 'signature', 'systemPrompt', 'knowledgeText', 'objective', 'restrictions', 'tone', 'length', 'emojis', 'replyMode', 'voice', 'agentMode',
        'audience', 'authorized', 'blocked', 'allowGroups', 'catalogEnabled', 'schedulingEnabled', 'efipay_pix_key', 'pixName', 'hours', 'pacing', 'manualPauseHours', 'guardrails', 'reminders', 'rating',
        'summary', 'webhookEnabled', 'webhookUrl', 'serviceMinutes'
    ];
    return Object.fromEntries(keys.map((k) => [k, config[k] ?? null]));
}

async function conversation(bridge, id, chatId, view, items, now) {
    const lead = await db.get('SELECT * FROM leads WHERE session_id = ? AND chat_id = ?', [id, chatId]);
    if (!lead) return null;
    const before = Number(view.antes) || null;
    const size = 60;
    const messages = await chatService.getChatMessages(id, chatId, size + 1, before);
    const [notes, tasks, scheduled, appointments, orders, campaigns, item] = [
        await notesService.list(id, chatId, 30),
        await db.all("SELECT * FROM tasks WHERE session_id = ? AND chat_id = ? AND status = 'pending' ORDER BY due_date", [id, chatId]),
        await scheduledService.pending(id, chatId),
        await schedulingService.upcoming(id, chatId),
        await orderService.getOrders(id, { chatId, limit: 5 }),
        await db.all('SELECT name, id FROM followup_sequences WHERE id IN (SELECT sequence_id FROM followup_jobs WHERE session_id = ? AND chat_id = ? AND status = ?)', [id, chatId, 'pending']),
        items.find((i) => i.chat === chatId)
    ];
    // Abrir a conversa é ler: some a contagem de não lidas.
    const newest = messages.at(-1)?.timestamp || 0;
    if (!before && newest > (lead.seen_at || 0)) await db.run('UPDATE leads SET seen_at = ? WHERE id = ?', [Math.max(newest, now), lead.id]);
    const { config } = bridge.main();
    return {
        ...row(lead),
        email: lead.email || '',
        resumo: lead.summary || '',
        humor: lead.sentiment || 'neutral',
        criado: lead.created_at,
        precisaDesde: lead.needs_human_since,
        atendida: handler.covers(config, chatId, lead),
        mensagens: messages.slice(-size).map(message),
        antes: before,
        temMais: messages.length > size,
        notas: notes.map((n) => ({ id: n.id, texto: n.content, de: n.author === 'ai' ? 'muse' : 'dono', em: n.created_at })),
        tarefas: tasks.map(task),
        agendadas: scheduled.map((s) => ({ id: s.id, tipo: s.kind, texto: s.content, para: s.run_at })),
        compromissos: appointments.map(appointment),
        pedidos: orders.map((o) => ({ id: o.id, situacao: o.status, total: o.total, em: o.created_at, itens: o.items.map((i) => `${i.quantity}x ${i.product_name}`) })),
        sequencias: campaigns.map((s) => ({ id: s.id, nome: s.name })),
        fila: item ? { ref: item.ref, rascunho: item.rascunho, arquivos: item.arquivos, escrevendo: item.escrevendo, parado: item.parado, pedido: item.pedido, desde: item.desde } : null
    };
}

/** Busca do Ctrl K: contatos pelo nome ou número, e trechos de conversas. */
async function search(id, text) {
    const clean = String(text || '').trim().slice(0, 80);
    if (clean.length < 2) return { contatos: [], mensagens: [] };
    const digits = clean.replace(/\D/g, '');
    const contacts = await db.all(
        `SELECT * FROM leads WHERE session_id = ? AND chat_id != '${SIMULATED}' AND (plano(name) LIKE ? ESCAPE '\\' ${digits.length >= 3 ? 'OR chat_id LIKE ?' : ''}) ORDER BY last_update DESC LIMIT 8`,
        [id, like(clean), ...(digits.length >= 3 ? [`%${digits}%`] : [])]
    );
    const messages = await db.all(
        `SELECT m.chat_id, m.content, m.transcript, m.timestamp, l.name FROM messages m JOIN leads l ON l.session_id = m.session_id AND l.chat_id = m.chat_id
         WHERE m.session_id = ? AND m.chat_id != '${SIMULATED}' AND plano(m.content || ' ' || COALESCE(m.transcript, '')) LIKE ? ESCAPE '\\' ORDER BY m.timestamp DESC LIMIT 8`,
        [id, like(clean)]
    );
    return {
        contatos: contacts.map(row),
        mensagens: messages.map((m) => ({ chat: m.chat_id, nome: m.name || phoneOf(m.chat_id), texto: excerpt([m.content, m.transcript].filter(Boolean).join(' '), clean), em: m.timestamp }))
    };
}

function excerpt(text, term) {
    const at = Math.max(0, fold(text).indexOf(fold(term)) - 40);
    return `${at ? '…' : ''}${text.replace(/\s+/g, ' ').slice(at, at + 140)}`;
}

module.exports = { base, screens, search, settings };
