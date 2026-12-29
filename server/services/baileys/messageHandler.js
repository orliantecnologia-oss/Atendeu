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
const catalogHandler = require('./catalogHandler');
const { buildSystemPrompt } = require('../ai/prompt');
const { parseResponse } = require('../ai/commands');
const { executeCommands } = require('./commandExecutor');

const HUMAN_TRIGGERS = /\b(atendente|humano|falar com (algu[eé]m|uma pessoa)|pessoa (de verdade|real)|gerente|reclama[cç][aã]o|procon)\b/i;
const SCHEDULING_TRIGGERS = /\b(agend\w*|marcar|remarcar|hor[aá]rios?|consulta|vagas?|dispon[ií]ve\w*)\b/i;
const OPT_OUT = /^\s*(sair|parar|descadastrar|cancelar inscri[cç][aã]o|stop)\s*[.!]?\s*$/i;
const OPT_IN = /^\s*voltar\s*[.!]?\s*$/i;
const DEBOUNCE_MS = 3000;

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
    return transcription.transcribe(buffer, config.audioApiKey || config.apiKey);
}

/** Resposta digitada por uma pessoa no celular: registra na conversa e pausa o robô. */
async function handleManualReply(sock, msg, config, io) {
    const text = extractText(msg.message);
    if (!text) return;
    const chatId = resolveChatId(msg.key);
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
    if (!config.active || (chatId.endsWith('@g.us') && !config.allowGroups)) return;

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
        reply({ sock, chatId, text: buffer.texts.join('\n'), pushName: msg.pushName, config: current, io }).catch((err) =>
            console.error('[Atendimento] Erro ao responder:', err.message)
        );
    }, config.debounceMs ?? DEBOUNCE_MS);
    buffers.set(key, buffer);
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
    let raw;
    try {
        raw = await messageQueue.add(
            async () => {
                const [history, products, columns, sequences, slots] = await Promise.all([
                    chatHistory.getHistory(config.id, chatId, 12),
                    config.catalogEnabled ? catalogService.getAvailableProducts(config.id) : [],
                    config.crmActive ? crmService.getColumns(config.id) : [],
                    followupService.getManualSequences(config.id),
                    config.schedulingEnabled && SCHEDULING_TRIGGERS.test(text) ? schedulingService.describeNextSlots(config.id) : ''
                ]);
                const prompt = buildSystemPrompt(config, {
                    knowledge: knowledgeBase.getRelevantContext(config.id, text),
                    products,
                    columns,
                    sequences,
                    slots,
                    needsHuman
                });
                return openRouter.generateResponse(
                    history.map((m) => ({ fromMe: m.role === 'assistant', body: m.content })),
                    prompt,
                    config.apiKey,
                    { model: config.model }
                );
            },
            { chatId: `${config.id}:${chatId}` }
        );
    } catch (err) {
        // Falta de crédito ou chave inválida é problema do lojista: o cliente final não deve ver isso.
        console.error(`[IA] Sessão ${config.id}:`, err.message);
        await notificationService.create(config.id, 'ai_error', describeAiError(err));
        await crmService.setBotPaused(config.id, chatId, true);
        await say('Recebi sua mensagem! Um atendente vai te responder em breve.');
        return;
    }

    const response = parseResponse(raw);
    // Uma pessoa pode ter assumido a conversa enquanto a IA pensava.
    if ((await crmService.getLead(config.id, chatId))?.bot_paused) return;

    const notices = await executeCommands(response.commands, { sock, chatId, pushName, config, io, say });
    const paragraphs = [response.text, ...notices].join('\n\n').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);

    for (const [i, paragraph] of paragraphs.entries()) {
        const typing = Math.min(Math.max(paragraph.length * 40, 800), 5000) + Math.random() * 400;
        await sock.sendPresenceUpdate('composing', chatId).catch(() => {});
        await sleep(config.typingDelay === false ? 0 : typing);
        const body = i === 0 && config.signature ? `*${config.signature}*\n${paragraph}` : paragraph;
        await sock.sendMessage(chatId, { text: body });
        await chatHistory.addMessage(config.id, chatId, 'assistant', paragraph);
    }
    await sock.sendPresenceUpdate('paused', chatId).catch(() => {});

    if (needsHuman) {
        await crmService.setBotPaused(config.id, chatId, true);
        await notificationService.create(config.id, 'human_request', `${pushName || 'Um cliente'} pediu atendimento humano.`);
        io.emit('leadUpdated', { sessionId: config.id, lead: await crmService.getLead(config.id, chatId) });
    }

    if (config.crmActive) {
        const total = await chatHistory.count(config.id, chatId);
        if (total === 2 || total === 4 || total % 6 < 2) {
            const lead = await crmService.autoQualify(config.id, chatId, config.apiKey, config.model);
            if (lead) io.emit('leadUpdated', { sessionId: config.id, lead });
        }
    }
}

function describeAiError(err) {
    const text = `${err.status || ''} ${err.message}`;
    if (text.includes('402')) return 'A IA parou: os créditos da OpenRouter acabaram.';
    if (text.includes('401')) return 'A IA parou: a chave da OpenRouter está ausente ou inválida.';
    if (text.includes('429')) return 'A IA está recebendo mais pedidos do que o limite da sua conta OpenRouter.';
    return 'A IA não conseguiu responder um cliente. Verifique a conversa.';
}

module.exports = { handleMessage, handleManualReply, reply, resolveChatId, extractText, HUMAN_TRIGGERS, OPT_OUT };
