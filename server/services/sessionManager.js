/** O WhatsApp conectado e a configuração dele. A instalação cria um só, mas o banco aceita outros. */
const crypto = require('crypto');
const BaileysConnection = require('./baileys/connection');
const { handleMessage, handleManualReply, ownChat, resolveChatId, extractText } = require('./baileys/messageHandler');
const chatHistory = require('./storage/chatHistory');
const { normalizeSettings } = require('../utils/schedule');
const db = require('../db/database');
const { assertSafeUrl } = require('../utils/netGuard');
const { COMPANY } = require('./owner');

const SESSION_ID = /^[A-Za-z0-9_-]{1,64}$/;
const HEALING_INTERVAL_MS = 60000;
// Definidos pelo servidor: nenhuma tela pode sobrescrevê-los.
const SERVER_FIELDS = ['id', 'status', 'companyId', 'company_id'];

const DEFAULT_PERSONA = `Você é o assistente virtual que cuida do WhatsApp de {DONO}.
Seja cordial, breve e natural. Responda o que souber pelas instruções, pela base de conhecimento e pela conversa.
Anote recados: quem falou, o que precisa e a urgência, e diga que vai avisar.
Não confirme encontros, prazos, pagamentos, empréstimos nem favores em nome de {DONO}: diga que vai consultar.
Assuntos íntimos, de saúde, dinheiro ou emergência: passe a conversa para {DONO}.`;

const httpError = (status, message) => Object.assign(new Error(message), { status });

/** Ajusta o que versões anteriores gravavam de outro jeito. */
function upgrade(config) {
    if (!config.replyMode) config.replyMode = { always: 'audio', match: 'espelhar' }[config.voice?.mode] || 'texto';
    if (config.voice) delete config.voice.mode;
    return config;
}

class SessionManager {
    constructor() {
        this.sessions = new Map(); // id -> { connection, config }
        this.defaultPersona = DEFAULT_PERSONA;
    }

    async initialize() {
        for (const row of await db.all('SELECT * FROM sessions')) {
            try {
                await this.addSession(upgrade({ ...JSON.parse(row.config), id: row.id }));
            } catch (err) {
                console.error(`[WhatsApp] ${row.id} não carregou:`, err.message);
            }
        }
        this.healingTimer = setInterval(() => this.heal(), HEALING_INTERVAL_MS);
    }

    heal() {
        for (const [id, { connection }] of this.sessions) {
            // Com as respostas desligadas, o WhatsApp ainda serve às conversas do dono, aos disparos e aos lembretes.
            if (connection.paired && !connection.isBusy && !connection.stopped) {
                console.log(`[WhatsApp] Recuperando a conexão de ${id}.`);
                connection.wake().catch((err) => console.error(`[WhatsApp] ${id}:`, err.message));
            }
        }
    }

    async save(config) {
        await db.run(
            `INSERT INTO sessions (id, company_id, name, config, is_active) VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, config = excluded.config, is_active = excluded.is_active`,
            [config.id, COMPANY, config.name, JSON.stringify(config), config.active ? 1 : 0]
        );
    }

    async addSession(config) {
        const getConfig = () => this.sessions.get(config.id)?.config;
        const connection = new BaileysConnection(
            {
                onMessage: (sock, msg) => {
                    const current = getConfig();
                    return current && handleMessage(sock, msg, current, getConfig);
                },
                onManualReply: async (sock, msg) => {
                    const current = getConfig();
                    if (!current) return;
                    // O dono escrevendo para si mesmo: pode ser "resumo" ou "desligar".
                    if ((await resolveChatId(sock, msg.key)) === ownChat(sock)) return this.onOwnerMessage?.(config.id, extractText(msg.message));
                    return handleManualReply(sock, msg, current);
                },
                onReceipt: (waId, receipt) => chatHistory.receipt(config.id, waId, receipt),
                onLoggedOut: () => this.onLoggedOut?.(config.id)
            },
            config.id,
            getConfig
        );
        const session = { connection, config };
        this.sessions.set(config.id, session);
        await this.save(config);
        // Sem vínculo, o QR Code só é gerado quando alguém pede para conectar.
        if (connection.hasCredentials()) connection.start().catch((err) => console.error(`[WhatsApp] ${config.id}:`, err.message));
        return session;
    }

    async createSession(sessionId) {
        if (!SESSION_ID.test(sessionId)) throw httpError(400, 'Nome de conexão inválido.');
        if (this.sessions.has(sessionId)) throw httpError(409, 'Esta conexão já existe.');
        return this.addSession({
            id: sessionId,
            name: 'Meu WhatsApp',
            active: true,
            agentMode: 'auto',
            audience: 'list', // só responde a quem o dono autorizar
            authorized: [],
            blocked: [],
            ownerName: '',
            businessName: '',
            systemPrompt: DEFAULT_PERSONA,
            knowledgeText: '',
            signature: 'Assistente virtual',
            replyMode: 'texto',
            objective: '',
            restrictions: '',
            tone: '',
            allowGroups: false,
            crmActive: true,
            catalogEnabled: false,
            schedulingEnabled: false,
            setupDone: false,
            efipay_pix_key: '',
            webhookEnabled: false,
            webhookUrl: '',
            apiExternalKey: `sk-${crypto.randomBytes(24).toString('hex')}`
        });
    }

    async deleteSession(sessionId) {
        const session = this.sessions.get(sessionId);
        if (!session) return;
        await session.connection.logout();
        await db.run('DELETE FROM sessions WHERE id = ?', [sessionId]);
        this.sessions.delete(sessionId);
    }

    getSession(sessionId) {
        return this.sessions.get(sessionId);
    }

    async updateSessionConfig(sessionId, changes) {
        const session = this.sessions.get(sessionId);
        if (!session) throw httpError(404, 'Nenhum WhatsApp configurado.');
        const next = normalizeSettings(changes);
        for (const field of SERVER_FIELDS) delete next[field];
        if (next.webhookUrl && next.webhookUrl !== session.config.webhookUrl) {
            next.webhookUrl = await assertSafeUrl(next.webhookUrl).catch((err) => {
                throw httpError(400, `Endereço do aviso: ${err.message}`);
            });
        }
        session.config = { ...session.config, ...next };
        await this.save(session.config);
        return session.config;
    }

    stopAll() {
        clearInterval(this.healingTimer);
        for (const { connection } of this.sessions.values()) connection.stop();
    }
}

module.exports = SessionManager;
