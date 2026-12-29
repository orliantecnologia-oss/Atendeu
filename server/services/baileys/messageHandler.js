const messageQueue = require('../queue/messageQueue');
const chatHistory = require('../storage/chatHistory');
const followupService = require('../followupService');
const crmService = require('../crmService');
const catalogService = require('../catalogService');
const schedulingService = require('../schedulingService');
const notificationService = require('../notificationService');
const knowledgeBase = require('../knowledgeBase');
const openRouter = require('../ai/openrouter');
const transcription = require('../ai/transcription');
const webhookDispatcher = require('../webhookDispatcher');
const notesService = require('../notesService');
const learningService = require('../learningService');
const orderService = require('../orderService');
const mediaStore = require('../mediaStore');
const files = require('../agent/files');
const agentQueue = require('../agent/queue');
const aiUsage = require('../aiUsage');
const guardrails = require('../ai/guardrails');
const db = require('../../db/database');
const { publish } = require('../events');
const { isOpen, nextOpening, describeMoment } = require('../../utils/schedule');
const { samePhone } = require('../../utils/phone');
const catalogHandler = require('./catalogHandler');
const { sentAt } = require('./connection');
const { buildSystemPrompt } = require('../ai/prompt');
const { parseResponse } = require('../ai/commands');
const { executeCommands } = require('./commandExecutor');

const HUMAN_TRIGGERS = /\b(atendente|humano|falar com (algu[eé]m|uma pessoa)|pessoa (de verdade|real)|gerente|reclama[cç][aã]o|procon)\b/i;
const SCHEDULING_TRIGGERS = /\b(agend\w*|marcar|remarcar|hor[aá]rios?|consulta|vagas?|dispon[ií]ve\w*)\b/i;
const OPT_OUT = /^\s*(sair|parar|descadastrar|cancelar inscri[cç][aã]o|stop)\s*[.!]?\s*$/i;
const OPT_IN = /^\s*voltar\s*[.!]?\s*$/i;
const HOUR = 3600000;
const DEBOUNCE_MS = 3000;
const AGENT_DEBOUNCE_MS = 8000; // cada ida ao agente gasta tokens: vale esperar a pessoa terminar de escrever
const STALE_MS = 24 * HOUR;
const MANUAL_PAUSE_MS = 2 * HOUR;
const MAX_ROUNDS_PER_HOUR = 60; // uma por minuto durante uma hora: só robô mantém esse ritmo
const MAX_STRANGERS = 30;
const SIMULATED = 'simulado@multbot'; // conversa de teste: passa por tudo, mas nada vai ao WhatsApp
const WAIT_FOR_HUMAN = 'Recebi sua mensagem! Um atendente vai te responder em breve.';
const WILL_CONFIRM = 'Vou confirmar essa informação com a equipe e já te respondo, tudo bem?';
const DEFAULT_AWAY = 'Olá! No momento estamos fechados. Abrimos {abertura} e respondemos você assim que chegarmos.';

const buffers = new Map(); // conversa -> mensagens aguardando o contato terminar de digitar
const strangers = new Map(); // bot -> quem escreveu sem estar autorizado: só nome e hora, só na memória
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Quem escreve as respostas é um agente de fora (o Muse), e não uma API com chave? */
const usesAgent = (config) => config.provider !== 'openrouter';

/**
 * O WhatsApp passou a identificar contatos por um código (@lid). Quando o número real vem junto,
 * ele é usado, para o contato não aparecer duplicado no CRM.
 */
function resolveChatId(key) {
    const { remoteJid, remoteJidAlt } = key;
    return remoteJid.endsWith('@lid') && remoteJidAlt?.endsWith('@s.whatsapp.net') ? remoteJidAlt : remoteJid;
}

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

/** O que a pessoa mandou além do texto. O agente ouve áudio e vê imagem; do resto, basta saber que chegou. */
function describeMedia(message) {
    const m = unwrap(message);
    if (m.audioMessage) return { label: `[Áudio de ${m.audioMessage.seconds || '?'} s]`, extension: 'ogg', size: m.audioMessage.fileLength };
    if (m.imageMessage) return { label: '[Imagem]', extension: m.imageMessage.mimetype === 'image/png' ? 'png' : 'jpg', size: m.imageMessage.fileLength };
    if (m.videoMessage) return { label: '[Vídeo]' };
    if (m.documentMessage) return { label: `[Arquivo: ${String(m.documentMessage.fileName || 'sem nome').slice(0, 80)}]` };
    if (m.locationMessage || m.liveLocationMessage) return { label: '[Localização]' };
    if (m.contactMessage || m.contactsArrayMessage) return { label: '[Contato]' };
    return null;
}

/** Texto da mensagem e, para o agente, o arquivo que veio junto. Devolve null quando não há o que responder. */
async function readContent(sock, msg, config) {
    const text = extractText(msg.message);
    if (usesAgent(config)) {
        const media = describeMedia(msg.message);
        if (!media) return text ? { text } : null;
        const file = media.extension && (await mediaStore.save(sock, msg, media));
        return { text: [media.label, text].filter(Boolean).join(' '), media: file || null };
    }
    if (!unwrap(msg.message).audioMessage) return text ? { text } : null;
    try {
        const buffer = await mediaStore.download(sock, msg);
        return { text: await transcription.transcribe(buffer, config.audioApiKey || config.apiKey, aiUsage.track(config, 'audio')), audio: true };
    } catch (err) {
        console.error('[Áudio] Falha na transcrição:', err.message);
        await sock.sendMessage(resolveChatId(msg.key), { text: 'Recebi seu áudio, mas não consegui entender. Pode escrever, por favor?' });
        return null;
    }
}

/**
 * O dono autorizou o robô a cuidar desta conversa? Fora disso, nada é respondido nem gravado: pode ser assunto particular.
 * Sem uma escolha do dono, a resposta é não.
 */
function attends(config, chatId) {
    if (chatId === SIMULATED) return true;
    if (!config.active) return false;
    if (chatId.endsWith('@g.us')) return config.audience === 'all' && !!config.allowGroups;
    if (config.audience === 'all') return true;
    const contact = chatId.split('@')[0];
    return chatId.endsWith('@s.whatsapp.net') && (config.authorized || []).some((phone) => samePhone(phone, contact));
}

/** Guarda quem ficou de fora, para o dono autorizar com um clique em vez de digitar o número. */
function noteStranger(config, chatId, name, at) {
    if (!config.active || !chatId.endsWith('@s.whatsapp.net')) return;
    const seen = strangers.get(config.id) || new Map();
    seen.delete(chatId);
    seen.set(chatId, { name: name || '', at });
    if (seen.size > MAX_STRANGERS) seen.delete(seen.keys().next().value);
    strangers.set(config.id, seen);
}

const listStrangers = (config) =>
    [...(strangers.get(config.id) || [])]
        .filter(([chatId]) => !attends(config, chatId))
        .map(([chatId, info]) => ({ phone: chatId.split('@')[0], ...info }))
        .reverse();

/** Resposta digitada pelo dono no celular: entra no histórico e tira o robô desta conversa por um tempo. */
async function handleManualReply(sock, msg, config, io) {
    const text = extractText(msg.message) || describeMedia(msg.message)?.label;
    if (!text) return;
    const chatId = resolveChatId(msg.key);
    if (!attends(config, chatId) && !(await crmService.getLead(config.id, chatId))) return;
    if (await chatHistory.has(config.id, msg.key.id)) return;
    const at = sentAt(msg);
    clearBuffer(config.id, chatId);
    await chatHistory.addMessage(config.id, chatId, 'assistant', text, { at, waId: msg.key.id });
    const hours = config.manualPauseHours;
    const pause = hours === undefined ? MANUAL_PAUSE_MS : hours * HOUR;
    await crmService.setBotPaused(config.id, chatId, true, { until: pause ? at + pause : null }); // 0: até alguém religar
    await agentQueue.close(config.id, chatId);
    io.emit('leadUpdated', { sessionId: config.id, lead: await crmService.getLead(config.id, chatId) });
}

function clearBuffer(sessionId, chatId) {
    const key = `${sessionId}:${chatId}`;
    clearTimeout(buffers.get(key)?.timer);
    buffers.delete(key);
}

/** Alguma mensagem recém-chegada ainda espera a pessoa terminar de digitar? */
const isSettling = () => buffers.size > 0;

const gotCampaign = async (sessionId, chatId) =>
    !!(await db.get("SELECT 1 FROM messages WHERE session_id = ? AND chat_id = ? AND source = 'campaign'", [sessionId, chatId]));

async function handleMessage(sock, msg, config, io, getConfig = () => config) {
    const chatId = resolveChatId(msg.key);
    const at = sentAt(msg);
    if (!attends(config, chatId)) return noteStranger(config, chatId, msg.pushName, at);
    if (await chatHistory.has(config.id, msg.key.id)) return;

    const content = await readContent(sock, msg, config);
    if (!content) return;
    const { text } = content;

    // O contato precisa existir antes de qualquer consulta ao CRM.
    const phone = chatId.split('@')[0];
    const lead = await crmService.trackInteraction(config.id, chatId, msg.pushName || phone, null);
    await chatHistory.addMessage(config.id, chatId, 'user', text, { at, waId: msg.key.id, media: content.media });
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
                    isGroup: chatId.endsWith('@g.us'),
                    senderName: msg.pushName || 'Desconhecido',
                    timestamp: Math.floor(at / 1000),
                    type: content.audio || content.media?.endsWith('.ogg') ? 'audio' : 'text'
                }
            },
            config.apiExternalKey
        );
    }

    // "Parar" só é sobre campanhas para quem recebeu uma; numa conversa pessoal é uma palavra como outra.
    const optOut = OPT_OUT.test(text) && (!usesAgent(config) || (await gotCampaign(config.id, chatId)));
    if (optOut || (OPT_IN.test(text) && lead.opted_out)) {
        await crmService.setOptOut(config.id, chatId, optOut);
        await sock.sendMessage(chatId, {
            text: optOut
                ? 'Pronto, você não receberá mais mensagens promocionais. Para voltar a receber, envie VOLTAR.'
                : 'Tudo certo! Você voltou a receber nossas novidades.'
        });
        return;
    }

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
    buffer.timer = setTimeout(() => {
        buffers.delete(key);
        const current = getConfig();
        if (!current || !attends(current, chatId)) return;
        respond({ sock, chatId, text: buffer.texts.join('\n'), pushName: msg.pushName, config: current, io }).catch((err) =>
            console.error('[Atendimento] Erro ao responder:', err.message)
        );
    }, config.debounceMs ?? (usesAgent(config) ? AGENT_DEBOUNCE_MS : DEBOUNCE_MS));
    buffers.set(key, buffer);
}

/** Decide se a conversa segue para quem escreve: expediente e robô do outro lado. */
async function respond({ sock, chatId, text, pushName, config, io }) {
    const lead = await crmService.getLead(config.id, chatId);
    if (!lead || lead.bot_paused) return;

    if (config.hours?.enabled && config.hours.mode === 'message' && !isOpen(config.hours)) {
        // Um aviso por período fechado; resumeAfterHours responde as mensagens quando abrir.
        if (lead.away_sent_at) return;
        const next = nextOpening(config.hours);
        const notice = (config.hours.message || DEFAULT_AWAY).replaceAll('{abertura}', next ? describeMoment(next) : 'em breve');
        await db.run('UPDATE leads SET away_sent_at = ? WHERE id = ?', [Date.now(), lead.id]);
        await sock.sendMessage(chatId, { text: notice });
        await chatHistory.addMessage(config.id, chatId, 'assistant', notice);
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

    const stop = config.guardrails !== false && !chatId.endsWith('@g.us') && (await runawayReason(config.id, chatId, lead.bot_resumed_at));
    if (stop) {
        await crmService.setBotPaused(config.id, chatId, true);
        await learningService.log(config.id, chatId, 'robot');
        await notificationService.create(config.id, 'system', `Robô pausado com ${lead.name || chatId.split('@')[0]}: ${stop}`);
        io.emit('leadUpdated', { sessionId: config.id, lead: await crmService.getLead(config.id, chatId) });
        return;
    }
    await reply({ sock, chatId, text, pushName, config, io });
}

/** Dois robôs conversando gastam créditos e podem bloquear o número. A contagem recomeça quando alguém religa o robô. */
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
async function resumeAfterHours(sessionManager, io) {
    for (const [sessionId, { config, connection }] of sessionManager.sessions) {
        const away = config.hours?.enabled && config.hours.mode === 'message';
        if (!config.active || !connection.isConnected || (away && !isOpen(config.hours))) continue;
        // Uma pessoa assumiu a conversa: o robô não precisa mais retomar.
        await db.run('UPDATE leads SET away_sent_at = NULL WHERE session_id = ? AND away_sent_at IS NOT NULL AND bot_paused = 1', [sessionId]);
        const leads = await db.all('SELECT chat_id, name FROM leads WHERE session_id = ? AND away_sent_at IS NOT NULL ORDER BY away_sent_at LIMIT 5', [sessionId]);
        for (const lead of leads) {
            // Acabou de escrever de novo: a resposta normal, em segundos, já junta o que estava pendente.
            if (buffers.has(`${sessionId}:${lead.chat_id}`)) continue;
            await respond({ sock: connection.getSocket(), chatId: lead.chat_id, text: '', pushName: lead.name, config, io }).catch((err) =>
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

/** Um deslize ganha uma segunda chance; dois viram "vou confirmar". */
async function askWithGuardrails(ask, { config, chatId, question, evidence }) {
    const first = parseResponse(await ask());
    const problems = review(config, first.text, evidence);
    if (!problems.length) return first;
    await learningService.log(config.id, chatId, 'blocked');
    const second = parseResponse(
        await ask(`CORREÇÃO: sua resposta anterior não foi enviada porque citou ${problems.join(', ')}, sem confirmação no catálogo ou na base. Escreva outra sem isso; se for o que o cliente perguntou, diga que vai confirmar.`)
    );
    if (!review(config, second.text, evidence).length) return second;
    await learningService.recordGap(config.id, chatId, question);
    return { text: WILL_CONFIRM, commands: [] };
}

/** Tudo que quem responde precisa saber: instruções, histórico e o material que autoriza cada preço citado. */
async function prepare(config, chatId, text) {
    const [history, products, columns, sequences, slots, notes, order] = await Promise.all([
        chatHistory.getHistory(config.id, chatId, 12),
        config.catalogEnabled ? catalogService.getAvailableProducts(config.id) : [],
        config.crmActive ? crmService.getColumns(config.id) : [],
        followupService.getManualSequences(config.id),
        config.schedulingEnabled && SCHEDULING_TRIGGERS.test(text) ? schedulingService.describeNextSlots(config.id) : '',
        notesService.list(config.id, chatId, 15),
        config.catalogEnabled ? orderService.getActiveOrder(config.id, chatId) : null
    ]);
    const knowledge = knowledgeBase.getRelevantContext(config.id, text);
    const by = (role) => history.filter((m) => m.role === role).map((m) => m.content);
    const previous = by('assistant');
    return {
        prompt: buildSystemPrompt(config, {
            knowledge,
            notes: notesService.format(notes),
            products,
            columns,
            sequences,
            slots,
            needsHuman: HUMAN_TRIGGERS.test(text)
        }),
        history,
        previous,
        ids: [...products, ...columns, ...sequences].map((item) => item.id),
        evidence: {
            // O que o contato escreve não autoriza preço ("você disse R$ 10"), nem o que a IA anotou sobre ele.
            sources: [
                config.systemPrompt, config.objective, config.restrictions, knowledge, ...previous,
                ...notes.filter((n) => n.author === 'human').map((n) => n.content)
            ].filter(Boolean),
            products,
            extra: order ? [order.total, order.delivery_fee, ...order.items.flatMap((i) => [i.unit_price, i.unit_price * i.quantity])] : [],
            said: [...by('user'), text].join('\n')
        }
    };
}

/** Executa os comandos da resposta e envia o texto, um parágrafo por mensagem. */
async function deliver({ sock, chatId, text, pushName, config, io, response, previous, ids, media = [] }) {
    const say = async (message) => {
        await sock.sendMessage(chatId, { text: message });
        await chatHistory.addMessage(config.id, chatId, 'assistant', message);
    };
    const notices = await executeCommands(response.commands, { sock, chatId, pushName, config, io, say });
    const visible = config.guardrails === false ? response.text : guardrails.stripIds(response.text, ids);
    let paragraphs = visible.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    if (config.guardrails !== false) paragraphs = guardrails.dropRepeated(paragraphs, previous);
    // Com áudio de voz, o texto é o que foi falado: fica no histórico, mas não é enviado de novo por escrito.
    const voice = media.find((item) => item.kind === 'voice');
    if (voice) paragraphs = [];
    // Um texto só e um arquivo só: vai como legenda.
    const caption = !voice && media.length === 1 && paragraphs.length === 1 && paragraphs[0].length <= 900 && files.canCaption(media[0]) ? paragraphs.shift() : '';
    paragraphs.push(...notices); // avisos do sistema ("horário ocupado") saem sempre, mesmo repetidos
    // A IA prometeu verificar algo: alguém precisa ficar sabendo.
    if (!response.commands.some((c) => c.name === 'UNKNOWN') && response.text !== WILL_CONFIRM && guardrails.admitsUnknown(visible)) {
        await learningService.recordGap(config.id, chatId, text);
    }

    let sentParts = 0;
    for (const [i, paragraph] of paragraphs.entries()) {
        const typing = Math.min(Math.max(paragraph.length * 40, 800), 5000) + Math.random() * 400;
        await sock.sendPresenceUpdate('composing', chatId).catch(() => {});
        await sleep(config.typingDelay === false ? 0 : typing);
        const body = i === 0 && config.signature ? `*${config.signature}*\n${paragraph}` : paragraph;
        try {
            await sock.sendMessage(chatId, { text: body });
        } catch (err) {
            throw Object.assign(err, { sentParts });
        }
        sentParts++;
        await chatHistory.addMessage(config.id, chatId, 'assistant', paragraph);
    }
    for (const item of media) {
        await sock.sendPresenceUpdate(item.kind === 'voice' ? 'recording' : 'composing', chatId).catch(() => {});
        await sleep(config.typingDelay === false ? 0 : 1500);
        const legend = caption && config.signature ? `*${config.signature}*\n${caption}` : caption;
        try {
            await sock.sendMessage(chatId, files.payload(item, legend));
        } catch (err) {
            throw Object.assign(err, { sentParts });
        }
        sentParts++;
        await chatHistory.addMessage(config.id, chatId, 'assistant', files.describe(item, item.kind === 'voice' ? visible : caption));
    }
    await sock.sendPresenceUpdate('paused', chatId).catch(() => {});

    // Se a própria IA já chamou uma pessoa (PAUSE_BOT), não avisa duas vezes.
    const handedOver = HUMAN_TRIGGERS.test(text) && !response.commands.some((c) => c.name === 'PAUSE_BOT');
    if (handedOver) {
        await crmService.setBotPaused(config.id, chatId, true, { waiting: true });
        await learningService.log(config.id, chatId, 'handoff');
        publish('human_requested', config.id, chatId, { reason: text });
        await notificationService.create(config.id, 'human_request', `${pushName || 'Um cliente'} pediu atendimento humano.`);
        io.emit('leadUpdated', { sessionId: config.id, lead: await crmService.getLead(config.id, chatId) });
    }

    await db.run('UPDATE leads SET needs_human_since = NULL WHERE session_id = ? AND chat_id = ? AND COALESCE(bot_paused, 0) = 0', [config.id, chatId]);
    return { parts: sentParts, handedOver };
}

async function reply({ sock, chatId, text, pushName, config, io }) {
    const say = async (message) => {
        await sock.sendMessage(chatId, { text: message });
        await chatHistory.addMessage(config.id, chatId, 'assistant', message);
    };

    if (config.catalogEnabled) {
        try {
            if (await catalogHandler.handle({ chatId, userMessage: text, pushName, config, io, say })) return;
        } catch (err) {
            console.error('[Catálogo]', err.message);
        }
    }
    if (usesAgent(config)) {
        await agentQueue.open(config.id, chatId);
        io.emit('agentQueue', { sessionId: config.id });
        return;
    }

    await sock.sendPresenceUpdate('composing', chatId).catch(() => {});
    let response;
    let context;
    try {
        response = await messageQueue.add(
            async () => {
                context = await prepare(config, chatId, text);
                const messages = context.history.map((m) => ({ fromMe: m.role === 'assistant', body: m.content }));
                const ask = (correction) =>
                    openRouter.generateResponse(messages, correction ? `${context.prompt}\n\n${correction}` : context.prompt, config.apiKey, {
                        model: config.model,
                        track: aiUsage.track(config, 'reply')
                    });
                return askWithGuardrails(ask, { config, chatId, question: text, evidence: context.evidence });
            },
            { chatId: `${config.id}:${chatId}` }
        );
    } catch (err) {
        // Falta de crédito ou chave inválida é problema do lojista: o cliente final não deve ver isso.
        console.error(`[IA] Sessão ${config.id}:`, err.message);
        await notificationService.create(config.id, 'ai_error', describeAiError(err));
        // No limite de gasto o robô volta sozinho no mês seguinte; por isso a conversa não é pausada.
        if (err.code === 'AI_BUDGET') {
            await db.run('UPDATE leads SET needs_human_since = COALESCE(needs_human_since, ?) WHERE session_id = ? AND chat_id = ?', [Date.now(), config.id, chatId]);
        } else {
            await crmService.setBotPaused(config.id, chatId, true, { waiting: true });
        }
        const [last] = (await chatHistory.getHistory(config.id, chatId, 10)).filter((m) => m.role === 'assistant').slice(-1);
        if (last?.content !== WAIT_FOR_HUMAN) await say(WAIT_FOR_HUMAN);
        return;
    }

    // Uma pessoa pode ter assumido a conversa enquanto a IA pensava.
    if ((await crmService.getLead(config.id, chatId))?.bot_paused) return;
    await deliver({ sock, chatId, text, pushName, config, io, response, previous: context.previous, ids: context.ids });
    await agentQueue.close(config.id, chatId); // quem voltar para o agente não recebe de novo o que já foi respondido

    if (config.crmActive) {
        const total = await chatHistory.count(config.id, chatId);
        if (total === 2 || total === 4 || total % 6 < 2) {
            const lead = await crmService.autoQualify(config.id, chatId, config.apiKey, config.model, aiUsage.track(config, 'qualify'));
            if (lead) io.emit('leadUpdated', { sessionId: config.id, lead });
        }
    }
}

function describeAiError(err) {
    if (err.code === 'AI_BUDGET') return 'A IA parou: o limite mensal de gasto que você definiu foi atingido.';
    const text = `${err.status || ''} ${err.message}`;
    if (text.includes('402')) return 'A IA parou: os créditos da OpenRouter acabaram.';
    if (text.includes('401')) return 'A IA parou: a chave da OpenRouter está ausente ou inválida.';
    if (text.includes('429')) return 'A IA está recebendo mais pedidos do que o limite da sua conta OpenRouter.';
    return 'A IA não conseguiu responder um cliente. Verifique a conversa.';
}

module.exports = {
    handleMessage, handleManualReply, reply, resumeAfterHours, resolveChatId, extractText, attends, usesAgent, listStrangers,
    prepare, review, deliver, isSettling, SIMULATED, WILL_CONFIRM, HUMAN_TRIGGERS, OPT_OUT
};
