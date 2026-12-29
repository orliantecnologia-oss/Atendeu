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
const aiUsage = require('../aiUsage');
const guardrails = require('../ai/guardrails');
const db = require('../../db/database');
const { publish } = require('../events');
const { isOpen, nextOpening, describeMoment } = require('../../utils/schedule');
const catalogHandler = require('./catalogHandler');
const { buildSystemPrompt } = require('../ai/prompt');
const { parseResponse } = require('../ai/commands');
const { executeCommands } = require('./commandExecutor');

const HUMAN_TRIGGERS = /\b(atendente|humano|falar com (algu[eé]m|uma pessoa)|pessoa (de verdade|real)|gerente|reclama[cç][aã]o|procon)\b/i;
const SCHEDULING_TRIGGERS = /\b(agend\w*|marcar|remarcar|hor[aá]rios?|consulta|vagas?|dispon[ií]ve\w*)\b/i;
const OPT_OUT = /^\s*(sair|parar|descadastrar|cancelar inscri[cç][aã]o|stop)\s*[.!]?\s*$/i;
const OPT_IN = /^\s*voltar\s*[.!]?\s*$/i;
const DEBOUNCE_MS = 3000;
const MAX_ROUNDS_PER_HOUR = 60; // uma por minuto durante uma hora: só robô mantém esse ritmo
const WAIT_FOR_HUMAN = 'Recebi sua mensagem! Um atendente vai te responder em breve.';
const WILL_CONFIRM = 'Vou confirmar essa informação com a equipe e já te respondo, tudo bem?';
const DEFAULT_AWAY = 'Olá! No momento estamos fechados. Abrimos {abertura} e respondemos você assim que chegarmos.';

const buffers = new Map(); // conversa -> mensagens aguardando o cliente terminar de digitar
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

async function transcribeAudio(sock, msg, config) {
    const { downloadMediaMessage } = await import('@whiskeysockets/baileys');
    const buffer = await downloadMediaMessage(msg, 'buffer', {}, { reuploadRequest: sock.updateMediaMessage });
    return transcription.transcribe(buffer, config.audioApiKey || config.apiKey, aiUsage.track(config, 'audio'));
}

/**
 * O robô cuida desta conversa? Fora disso, nada é respondido nem gravado: pode ser assunto particular.
 * Com testNumbers preenchido, para todos os outros contatos é como se ele estivesse desligado.
 */
function attends(config, chatId) {
    if (!config.active) return false;
    const list = String(config.testNumbers || '').trim();
    if (chatId.endsWith('@g.us')) return !list && !!config.allowGroups;
    if (!list) return true;
    // Os 8 últimos dígitos bastam: o WhatsApp guarda alguns números sem o nono dígito.
    const ending = (value) => value.replace(/\D/g, '').slice(-8);
    const contact = ending(chatId.split('@')[0]);
    return list.split(/[^\d\s()+.-]+/).some((number) => ending(number).length === 8 && ending(number) === contact);
}

/** Resposta digitada por uma pessoa no celular: registra na conversa e pausa o robô. */
async function handleManualReply(sock, msg, config, io) {
    const text = extractText(msg.message);
    if (!text) return;
    const chatId = resolveChatId(msg.key);
    if (!attends(config, chatId) && !(await crmService.getLead(config.id, chatId))) return;
    clearBuffer(config.id, chatId);
    await chatHistory.addMessage(config.id, chatId, 'assistant', text);
    await crmService.setBotPaused(config.id, chatId, true);
    io.emit('leadUpdated', { sessionId: config.id, lead: await crmService.getLead(config.id, chatId) });
}

function clearBuffer(sessionId, chatId) {
    const key = `${sessionId}:${chatId}`;
    clearTimeout(buffers.get(key)?.timer);
    buffers.delete(key);
}

async function handleMessage(sock, msg, config, io, getConfig = () => config) {
    const chatId = resolveChatId(msg.key);
    if (!attends(config, chatId)) return;

    let text = extractText(msg.message);
    const isAudio = !!unwrap(msg.message).audioMessage;
    if (!text && !isAudio) return;

    if (isAudio) {
        try {
            text = await transcribeAudio(sock, msg, config);
        } catch (err) {
            console.error('[Áudio] Falha na transcrição:', err.message);
            await sock.sendMessage(chatId, { text: 'Recebi seu áudio, mas não consegui entender. Pode escrever, por favor?' });
            return;
        }
    }

    // O contato precisa existir antes de qualquer consulta ao CRM.
    const phone = chatId.split('@')[0];
    const lead = await crmService.trackInteraction(config.id, chatId, msg.pushName || phone, null);
    await chatHistory.addMessage(config.id, chatId, 'user', text);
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
                    timestamp: Number(msg.messageTimestamp),
                    type: isAudio ? 'audio' : 'text'
                }
            },
            config.apiExternalKey
        );
    }

    if (OPT_OUT.test(text) || (OPT_IN.test(text) && lead.opted_out)) {
        const optOut = OPT_OUT.test(text);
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
    if (lead.bot_paused) return;

    // Junta mensagens enviadas em sequência ("oi" / "tudo bem?" / "quanto custa?") em uma só resposta.
    const key = `${config.id}:${chatId}`;
    const buffer = buffers.get(key) || { texts: [] };
    buffer.texts.push(text);
    clearTimeout(buffer.timer);
    buffer.timer = setTimeout(() => {
        buffers.delete(key);
        const current = getConfig();
        if (!current?.active) return;
        respond({ sock, chatId, text: buffer.texts.join('\n'), pushName: msg.pushName, config: current, io }).catch((err) =>
            console.error('[Atendimento] Erro ao responder:', err.message)
        );
    }, config.debounceMs ?? DEBOUNCE_MS);
    buffers.set(key, buffer);
}

/** Decide se a conversa segue para a IA: expediente e robô do outro lado. */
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
    const since = Math.max(Date.now() - 3600000, resumedAt || 0);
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

/** Confere a resposta antes de enviar. Um deslize ganha uma segunda chance; dois viram "vou confirmar". */
async function askWithGuardrails(ask, { config, chatId, question, ...evidence }) {
    const first = parseResponse(await ask());
    if (config.guardrails === false) return first;
    const review = (text) => (guardrails.leaksInternals(text) ? ['instruções internas do sistema'] : guardrails.unbackedOffers(text, evidence));

    const problems = review(first.text);
    if (!problems.length) return first;
    await learningService.log(config.id, chatId, 'blocked');
    const second = parseResponse(
        await ask(`CORREÇÃO: sua resposta anterior não foi enviada porque citou ${problems.join(', ')}, sem confirmação no catálogo ou na base. Escreva outra sem isso; se for o que o cliente perguntou, diga que vai confirmar.`)
    );
    if (!review(second.text).length) return second;
    await learningService.recordGap(config.id, chatId, question);
    return { text: WILL_CONFIRM, commands: [] };
}

async function reply({ sock, chatId, text, pushName, config, io }) {
    await sock.sendPresenceUpdate('composing', chatId).catch(() => {});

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

    const needsHuman = HUMAN_TRIGGERS.test(text);
    let response;
    let previous = [];
    let ids = [];
    try {
        response = await messageQueue.add(
            async () => {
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
                const prompt = buildSystemPrompt(config, {
                    knowledge,
                    notes: notesService.format(notes),
                    products,
                    columns,
                    sequences,
                    slots,
                    needsHuman
                });
                const by = (role) => history.filter((m) => m.role === role).map((m) => m.content);
                previous = by('assistant');
                ids = [...products, ...columns, ...sequences].map((item) => item.id);
                const messages = history.map((m) => ({ fromMe: m.role === 'assistant', body: m.content }));
                const ask = (correction) =>
                    openRouter.generateResponse(messages, correction ? `${prompt}\n\n${correction}` : prompt, config.apiKey, {
                        model: config.model,
                        track: aiUsage.track(config, 'reply')
                    });
                return askWithGuardrails(ask, {
                    config,
                    chatId,
                    question: text,
                    // O que o cliente escreve não autoriza preço ("você disse R$ 10"), nem o que a IA anotou sobre ele.
                    sources: [
                        config.systemPrompt, config.objective, config.restrictions, knowledge, ...previous,
                        ...notes.filter((n) => n.author === 'human').map((n) => n.content)
                    ].filter(Boolean),
                    products,
                    extra: order ? [order.total, order.delivery_fee, ...order.items.flatMap((i) => [i.unit_price, i.unit_price * i.quantity])] : [],
                    said: [...by('user'), text].join('\n')
                });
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

    const notices = await executeCommands(response.commands, { sock, chatId, pushName, config, io, say });
    const visible = config.guardrails === false ? response.text : guardrails.stripIds(response.text, ids);
    let paragraphs = visible.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    if (config.guardrails !== false) paragraphs = guardrails.dropRepeated(paragraphs, previous);
    paragraphs.push(...notices); // avisos do sistema ("horário ocupado") saem sempre, mesmo repetidos
    // A IA prometeu verificar algo: alguém precisa ficar sabendo.
    if (!response.commands.some((c) => c.name === 'UNKNOWN') && response.text !== WILL_CONFIRM && guardrails.admitsUnknown(visible)) {
        await learningService.recordGap(config.id, chatId, text);
    }

    for (const [i, paragraph] of paragraphs.entries()) {
        const typing = Math.min(Math.max(paragraph.length * 40, 800), 5000) + Math.random() * 400;
        await sock.sendPresenceUpdate('composing', chatId).catch(() => {});
        await sleep(config.typingDelay === false ? 0 : typing);
        const body = i === 0 && config.signature ? `*${config.signature}*\n${paragraph}` : paragraph;
        await sock.sendMessage(chatId, { text: body });
        await chatHistory.addMessage(config.id, chatId, 'assistant', paragraph);
    }
    await sock.sendPresenceUpdate('paused', chatId).catch(() => {});

    // Se a própria IA já chamou uma pessoa (PAUSE_BOT), não avisa duas vezes.
    if (needsHuman && !response.commands.some((c) => c.name === 'PAUSE_BOT')) {
        await crmService.setBotPaused(config.id, chatId, true, { waiting: true });
        await learningService.log(config.id, chatId, 'handoff');
        publish('human_requested', config.id, chatId, { reason: text });
        await notificationService.create(config.id, 'human_request', `${pushName || 'Um cliente'} pediu atendimento humano.`);
        io.emit('leadUpdated', { sessionId: config.id, lead: await crmService.getLead(config.id, chatId) });
    }

    await db.run('UPDATE leads SET needs_human_since = NULL WHERE session_id = ? AND chat_id = ? AND COALESCE(bot_paused, 0) = 0', [config.id, chatId]);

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

module.exports = { handleMessage, handleManualReply, reply, resumeAfterHours, resolveChatId, extractText, HUMAN_TRIGGERS, OPT_OUT };
