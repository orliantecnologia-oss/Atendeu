const crypto = require('crypto');
const BaileysConnection = require('./baileys/connection');
const { handleMessage, handleManualReply } = require('./baileys/messageHandler');
const { buildSystemPrompt } = require('./ai/prompt');
const { parseResponse } = require('./ai/commands');
const openRouter = require('./ai/openrouter');
const knowledgeBase = require('./knowledgeBase');
const catalogService = require('./catalogService');
const aiUsage = require('./aiUsage');
const { normalizeSettings } = require('../utils/schedule');
const db = require('../db/database');
const { assertSafeUrl } = require('../utils/netGuard');
const { COMPANY } = require('./owner');

const SESSION_ID = /^[A-Za-z0-9_-]{1,64}$/;
const HEALING_INTERVAL_MS = 60000;
// Definidos pelo servidor; a tela devolve a configuração inteira e não pode sobrescrevê-los.
const SERVER_FIELDS = ['id', 'status', 'companyId', 'company_id'];
// A tela gravava estes modelos em todo bot, sem ninguém escolher. Saíram da OpenRouter: vale o AI_MODEL.
const RETIRED_MODELS = new Set(['deepseek/deepseek-r1', 'deepseek/deepseek-r1-0528:free']);

const DEFAULT_PERSONA = `Você é o assistente virtual que cuida do WhatsApp de {DONO}.
Seja cordial, breve e natural. Responda o que souber pelas instruções, pela base de conhecimento e pela conversa.
Anote recados: quem falou, o que precisa e a urgência, e diga que vai avisar.
Não confirme encontros, prazos, pagamentos, empréstimos nem favores em nome de {DONO}: diga que vai consultar.
Assuntos íntimos, de saúde, dinheiro ou emergência: passe a conversa para {DONO}.`;

const httpError = (status, message) => Object.assign(new Error(message), { status });

class SessionManager {
    constructor(io) {
        this.io = io;
        this.sessions = new Map(); // id -> { connection, config, companyId }
        io.resolveCompany = (sessionId) => this.sessions.get(sessionId)?.companyId || null;
    }

    async initialize() {
        const rows = await db.all('SELECT * FROM sessions');
        for (const row of rows) {
            try {
                const companyId = row.company_id || COMPANY;
                const config = { ...JSON.parse(row.config), id: row.id };
                if (RETIRED_MODELS.has(config.model)) delete config.model;
                await this.addSession(config, companyId);
            } catch (err) {
                console.error(`[SessionManager] Sessão ${row.id} não carregada:`, err.message);
            }
        }
        await db.run(
            `UPDATE quick_replies SET company_id = COALESCE(
                (SELECT company_id FROM sessions WHERE sessions.id = quick_replies.session_id), ?) WHERE company_id IS NULL`,
            [COMPANY]
        );
        this.healingTimer = setInterval(() => this.heal(), HEALING_INTERVAL_MS);
        console.log(`[SessionManager] ${this.sessions.size} sessões carregadas.`);
    }

    heal() {
        for (const [id, { config, connection }] of this.sessions) {
            // Com as respostas desligadas, o WhatsApp ainda serve às conversas manuais, campanhas e lembretes.
            if (connection.paired && !connection.isBusy && !connection.stopped) {
                console.log(`[SessionManager] Recuperando a sessão ${id}.`);
                connection.wake().catch((err) => console.error(`[SessionManager] ${id}:`, err.message));
            }
        }
    }

    async save({ config, companyId }) {
        await db.run(
            `INSERT INTO sessions (id, company_id, name, config, is_active) VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET company_id = excluded.company_id, name = excluded.name,
                config = excluded.config, is_active = excluded.is_active`,
            [config.id, companyId, config.name, JSON.stringify(config), config.active ? 1 : 0]
        );
    }

    async addSession(config, companyId) {
        const getConfig = () => this.sessions.get(config.id)?.config;
        const connection = new BaileysConnection(
            this.io,
            {
                onMessage: (sock, msg) => {
                    const current = getConfig();
                    return current && handleMessage(sock, msg, current, this.io, getConfig);
                },
                onManualReply: (sock, msg) => {
                    const current = getConfig();
                    return current && handleManualReply(sock, msg, current, this.io);
                },
                onLoggedOut: () => this.onLoggedOut?.(config.id)
            },
            config.id,
            getConfig
        );
        const session = { connection, config, companyId };
        this.sessions.set(config.id, session);
        await this.save(session);
        // Sem vínculo, o QR Code só é gerado quando alguém pede para conectar.
        if (connection.hasCredentials()) connection.start().catch((err) => console.error(`[SessionManager] ${config.id}:`, err.message));
        return session;
    }

    async createSession(sessionId, companyId) {
        if (!SESSION_ID.test(sessionId)) throw httpError(400, 'ID de sessão inválido.');
        if (this.sessions.has(sessionId)) throw httpError(409, 'Já existe uma sessão com este ID.');
        return this.addSession(
            {
                id: sessionId,
                name: sessionId === 'principal' ? 'Meu WhatsApp' : `Sessão ${sessionId}`,
                active: true,
                provider: 'agent', // quem escreve é o Muse; 'openrouter' usa uma chave de API
                agentMode: 'auto',
                audience: 'list', // só responde a quem o dono autorizar
                authorized: [],
                ownerName: '',
                apiKey: '',
                systemPrompt: DEFAULT_PERSONA,
                signature: 'Assistente virtual',
                objective: '',
                restrictions: '',
                greeting: '',
                tone: '',
                allowGroups: false,
                crmActive: true,
                catalogEnabled: false,
                schedulingEnabled: false,
                efipay_pix_key: '',
                webhookEnabled: false,
                webhookUrl: '',
                apiExternalKey: `sk-${crypto.randomBytes(24).toString('hex')}`
            },
            companyId
        );
    }

    async deleteSession(sessionId) {
        const session = this.sessions.get(sessionId);
        if (!session) return;
        await session.connection.logout();
        await db.run('DELETE FROM sessions WHERE id = ?', [sessionId]);
        this.io.emit('sessionDeleted', sessionId); // antes de remover do mapa: o dono ainda é conhecido
        this.sessions.delete(sessionId);
    }

    canAccess(user, sessionId) {
        return this.sessions.get(sessionId)?.companyId === user.companyId;
    }

    getSession(sessionId) {
        return this.sessions.get(sessionId);
    }

    toPublic({ config, connection }) {
        return {
            ...config,
            status: { connected: connection.isConnected, qr: connection.qrCode, user: connection.sock?.user }
        };
    }

    listFor(user) {
        return [...this.sessions.entries()].filter(([id]) => this.canAccess(user, id)).map(([, s]) => this.toPublic(s));
    }

    idsFor(user) {
        return [...this.sessions.keys()].filter((id) => this.canAccess(user, id));
    }

    findByApiKey(apiKey, sessionId) {
        const given = crypto.createHash('sha256').update(String(apiKey)).digest();
        const matches = (s) =>
            s?.config.apiExternalKey &&
            crypto.timingSafeEqual(crypto.createHash('sha256').update(s.config.apiExternalKey).digest(), given);
        if (sessionId) {
            const session = this.sessions.get(sessionId);
            if (matches(session)) return session;
        }
        return [...this.sessions.values()].find(matches) || null;
    }

    async updateSessionConfig(sessionId, changes) {
        const session = this.sessions.get(sessionId);
        if (!session) throw httpError(404, 'Sessão não encontrada.');
        const next = normalizeSettings(changes);
        for (const field of SERVER_FIELDS) delete next[field];
        if (RETIRED_MODELS.has(next.model)) delete next.model;

        if (next.webhookUrl && next.webhookUrl !== session.config.webhookUrl) {
            next.webhookUrl = await assertSafeUrl(next.webhookUrl).catch((err) => {
                throw httpError(400, `Webhook: ${err.message}`);
            });
        }

        session.config = { ...session.config, ...next };
        await this.save(session);
        this.io.emit('configUpdated', { sessionId, config: session.config });
        return session.config;
    }

    /** Laboratório de Testes: mesmo prompt do atendimento real, sem executar os comandos. */
    async testSession(sessionId, message, history = []) {
        const { config } = this.sessions.get(sessionId);
        if (config.provider !== 'openrouter') throw httpError(409, 'Quem responde é o Muse. Faça o teste na aba Muse.');
        const prompt = buildSystemPrompt(config, {
            knowledge: knowledgeBase.getRelevantContext(sessionId, message),
            products: config.catalogEnabled ? await catalogService.getAvailableProducts(sessionId) : []
        });
        const messages = [...history.slice(-20).map((m) => ({ fromMe: m.role === 'assistant', body: m.content })), { fromMe: false, body: message }];
        const { text, commands } = parseResponse(await openRouter.generateResponse(messages, prompt, config.apiKey, { model: config.model, track: aiUsage.track(config, 'test') }));
        return { response: text, commands };
    }

    stopAll() {
        clearInterval(this.healingTimer);
        for (const { connection } of this.sessions.values()) connection.stop();
    }
}

module.exports = SessionManager;
