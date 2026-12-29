/**
 * O que o painel do Muse sabe fazer. A mesma lista atende o Espaço (dentro do Muse) e a aba "Muse" do painel local.
 * Toda operação devolve o estado completo, para a tela nunca ficar com uma informação velha.
 */
const db = require('../../db/database');
const crmService = require('../crmService');
const chatService = require('../chatService');
const learningService = require('../learningService');
const files = require('./files');
const { SIMULATED } = require('../baileys/messageHandler');
const { parsePhone, parsePhones, samePhone, formatChat } = require('../../utils/phone');

const clip = (text, max) => String(text || '').trim().slice(0, max);
const fail = (status, message) => Object.assign(new Error(message), { status });

function phoneOrFail(raw) {
    const phone = parsePhone(raw);
    if (!phone) throw fail(400, 'Escreva o número com DDD, como 11 98765-4321.');
    return phone;
}

async function knownChat(sessionId, chatId) {
    const lead = await crmService.getLead(sessionId, String(chatId || ''));
    if (!lead) throw fail(404, 'Conversa não encontrada.');
    return lead;
}

function createPanel(bridge) {
    const { manager } = bridge;
    const save = (changes) => manager.updateSessionConfig(bridge.main().config.id, changes);

    const operations = {
        async estado() {},

        /** Mostra o QR Code. A tela consulta de novo a cada poucos segundos e recebe o código sempre atual. */
        async conectar() {
            const { connection } = bridge.main();
            connection.pairing = null;
            if (!connection.isBusy) await connection.wake();
        },
        codigo: ({ numero }) => bridge.main().connection.pair(phoneOrFail(numero)),
        cancelar: async () => {
            const { connection } = bridge.main();
            if (!connection.paired) connection.stop();
        },
        desconectar: () => bridge.main().connection.logout(),

        async autorizar({ numeros }) {
            const added = parsePhones(numeros);
            if (!added.length) throw fail(400, 'Escreva ao menos um número com DDD.');
            const { config } = bridge.main();
            await save({ audience: 'list', authorized: [...(config.authorized || []), ...added] });
        },
        async desautorizar({ numero }) {
            const { config } = bridge.main();
            await save({ authorized: (config.authorized || []).filter((phone) => !samePhone(phone, String(numero))) });
        },
        publico: ({ valor }) => save({ audience: valor === 'all' ? 'all' : 'list' }),
        modo: ({ valor }) => save({ agentMode: valor === 'approve' ? 'approve' : 'auto' }),
        ativo: ({ valor }) => save({ active: !!valor }),
        dono: ({ nome }) => save({ ownerName: String(nome || '').replace(/\s+/g, ' ').trim().slice(0, 80) }),
        persona: ({ texto }) => save({ systemPrompt: String(texto || '').trim().slice(0, 12000) }),
        /** Tudo o que define o jeito de atender, salvo de uma vez. */
        agente: ({ dono, persona, assinatura, tom, tamanho, emojis, objetivo, limites }) =>
            save({
                ownerName: String(dono || '').replace(/\s+/g, ' ').trim().slice(0, 80),
                systemPrompt: clip(persona, 12000),
                signature: clip(assinatura, 60).replace(/[*\n]/g, ''),
                tone: clip(tom, 600),
                length: ['curta', 'media', 'completa'].includes(tamanho) ? tamanho : '',
                emojis: ['nunca', 'poucos', 'livre'].includes(emojis) ? emojis : '',
                objective: clip(objetivo, 3000),
                restrictions: clip(limites, 3000)
            }),
        voz: ({ modo, nome, estilo }) =>
            save({ voice: { mode: ['match', 'always'].includes(modo) ? modo : 'never', name: clip(nome, 80), style: clip(estilo, 300) } }),
        amostra({ nome }) {
            const voice = (bridge.main().config.voices || []).find((v) => v.name === nome);
            if (!voice?.sample) throw fail(404, 'Esta voz não tem amostra.');
            return { sample: { name: voice.name, url: files.sampleUrl(voice.sample) } };
        },
        esquecer: ({ id }) => learningService.dismiss(bridge.main().config.id, String(id)),
        ensinar: ({ pergunta, resposta }) => learningService.answer(bridge.main().config.id, null, { question: pergunta, answer: resposta }),

        aprovar: ({ ref, texto }) => bridge.approve(String(ref), texto),
        ignorar: ({ ref }) => bridge.ignore(String(ref)),
        testar: ({ texto }) => bridge.simulate(texto),

        async pausar({ chat, valor }) {
            const { id } = bridge.main().config;
            await knownChat(id, chat);
            await crmService.setBotPaused(id, chat, !!valor);
        },
        async enviar({ chat, texto }) {
            const { id } = bridge.main().config;
            const text = String(texto || '').trim();
            if (!text) throw fail(400, 'Escreva a mensagem.');
            if (chat === SIMULATED) throw fail(400, 'Use o teste para esta conversa.');
            await knownChat(id, chat);
            await chatService.sendMessage(id, chat, text, 'text', {}, manager);
            await crmService.setBotPaused(id, chat, true, { until: Date.now() + 2 * 3600000 }); // o dono assumiu
        }
    };

    async function conversations(sessionId) {
        const rows = await db.all(
            `SELECT l.chat_id, l.name, l.bot_paused, l.needs_human_since,
                    (SELECT content FROM messages m WHERE m.session_id = l.session_id AND m.chat_id = l.chat_id ORDER BY timestamp DESC, id DESC LIMIT 1) AS last,
                    (SELECT MAX(timestamp) FROM messages m WHERE m.session_id = l.session_id AND m.chat_id = l.chat_id) AS at
             FROM leads l WHERE l.session_id = ? AND l.chat_id != ? ORDER BY at DESC LIMIT 30`,
            [sessionId, SIMULATED]
        );
        return rows
            .filter((r) => r.at)
            .map((r) => ({
                chat: r.chat_id,
                name: r.name || formatChat(r.chat_id),
                phone: formatChat(r.chat_id),
                paused: !!r.bot_paused,
                needsYou: !!r.needs_human_since,
                last: String(r.last || '').slice(0, 140),
                at: r.at
            }));
    }

    return async function run(operation, args = {}) {
        if (!Object.hasOwn(operations, operation)) throw fail(404, 'Operação desconhecida.');
        const result = await operations[operation](args || {});
        const state = await bridge.overview();
        const { config } = bridge.main();
        const messages = args?.aberta
            ? (await chatService.getChatMessages(config.id, String(args.aberta), 60)).map(({ id, role, content, timestamp }) => ({ id, role, content, timestamp }))
            : [];
        const taught = (await learningService.list(config.id)).filter((g) => g.status === 'answered').map(({ id, question, answer }) => ({ id, question, answer }));
        return { ...state, taught, sample: result?.sample || null, persona: config.systemPrompt || '', conversations: await conversations(config.id), messages };
    };
}

module.exports = { createPanel };
