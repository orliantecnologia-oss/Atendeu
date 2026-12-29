const pino = require('pino');
const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');
const webhookDispatcher = require('../webhookDispatcher');

const BACKOFF_MS = [1000, 2000, 5000, 10000, 15000, 20000, 30000];
const MAX_ATTEMPTS = 10;
const baseDir = process.env.USER_DATA_PATH || path.join(__dirname, '../..');

let cachedVersion = null;
/** Versão do WhatsApp Web; sem internet ou com o GitHub fora, usa a embutida na biblioteca. */
async function getVersion(baileys) {
    if (cachedVersion && Date.now() - cachedVersion.at < 6 * 3600 * 1000) return cachedVersion.version;
    const result = await Promise.race([
        baileys.fetchLatestBaileysVersion().catch(() => null),
        new Promise((resolve) => setTimeout(() => resolve(null), 8000))
    ]);
    if (!result?.version) return undefined;
    cachedVersion = { version: result.version, at: Date.now() };
    return result.version;
}

class BaileysConnection {
    /**
     * @param {{ emit: Function }} io
     * @param {{ onMessage: Function, onManualReply: Function }} handlers
     */
    constructor(io, handlers, sessionId, getConfig) {
        this.io = io;
        this.handlers = handlers;
        this.sessionId = sessionId;
        this.getConfig = getConfig;
        this.authFolder = path.join(baseDir, 'auth_info_baileys', `session_${sessionId}`);
        this.sock = null;
        this.isConnected = false;
        this.qrCode = null;
        this.reconnectAttempts = 0;
        this.reconnectTimer = null;
        this.starting = false;
        this.stopped = false;
        this.paired = false; // já leu o QR Code e as credenciais continuam salvas
    }

    /** Há uma conexão em andamento ou uma tentativa já agendada? */
    get isBusy() {
        return this.starting || this.isConnected || !!this.qrCode || !!this.reconnectTimer || !!this.sock;
    }

    log(message) {
        console.log(`[Sessão ${this.sessionId}] ${message}`);
    }

    scheduleStart(delay) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            this.start().catch((err) => this.log(`Falha ao conectar: ${err.message}`));
        }, delay);
    }

    /** Religa uma conexão parada, sem apagar o pareamento. */
    async wake() {
        if (this.isBusy) return;
        this.reconnectAttempts = 0;
        await this.start();
    }

    async start() {
        if (this.starting) return;
        this.starting = true;
        this.stopped = false;
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
        try {
            this.closeSocket();
            const baileys = await import('@whiskeysockets/baileys'); // v7 é somente ESM
            const { state, saveCreds } = await baileys.useMultiFileAuthState(this.authFolder);
            this.paired = !!state.creds.me;
            const version = await getVersion(baileys);
            if (this.stopped) return;

            const sock = baileys.makeWASocket({
                ...(version ? { version } : {}),
                logger: pino({ level: 'silent' }),
                auth: state,
                browser: baileys.Browsers.appropriate('Chrome'),
                markOnlineOnConnect: false,
                syncFullHistory: false
            });
            this.sock = sock;
            sock.ev.on('creds.update', saveCreds);
            sock.ev.on('connection.update', (update) => {
                if (sock === this.sock) this.onConnectionUpdate(update, baileys.DisconnectReason);
            });
            sock.ev.on('messages.upsert', (event) => {
                if (sock === this.sock) this.onMessages(sock, event);
            });
        } finally {
            this.starting = false;
        }
    }

    onConnectionUpdate({ connection, lastDisconnect, qr }, DisconnectReason) {
        if (qr || connection) {
            this.notifyWebhook(qr ? 'qr_code_generated' : 'connection_update', {
                status: connection || 'awaiting_scan',
                qr: qr || null,
                details: lastDisconnect?.error?.message || null
            });
        }

        if (qr) {
            QRCode.toDataURL(qr)
                .then((url) => {
                    if (this.stopped || this.isConnected) return;
                    this.qrCode = url;
                    this.io.emit('qr', { sessionId: this.sessionId, url });
                    this.io.emit('status', { sessionId: this.sessionId, connected: false, qr: url });
                })
                .catch((err) => this.log(`Erro ao gerar QR Code: ${err.message}`));
        }

        if (connection === 'open') {
            this.log('Conectado.');
            this.isConnected = true;
            this.paired = true;
            this.reconnectAttempts = 0;
            this.qrCode = null;
            this.io.emit('status', { sessionId: this.sessionId, connected: true, qr: null, user: this.sock.user });
        }

        if (connection === 'close') {
            const code = lastDisconnect?.error?.output?.statusCode;
            this.sock = null;
            this.isConnected = false;
            this.qrCode = null;
            this.io.emit('status', { sessionId: this.sessionId, connected: false, qr: null });
            if (this.stopped) return;

            if (code === DisconnectReason.loggedOut) {
                this.log('Desconectado pelo celular. Gerando novo QR Code.');
                this.clearAuth();
                this.scheduleStart(2000);
            } else if (code === DisconnectReason.connectionReplaced) {
                // Reconectar aqui criaria uma disputa infinita com o outro servidor.
                this.stopped = true;
                this.fail('Este número foi conectado em outro lugar. Reinicie a sessão para usá-la aqui.');
            } else if (this.reconnectAttempts < MAX_ATTEMPTS) {
                const delay = BACKOFF_MS[Math.min(this.reconnectAttempts, BACKOFF_MS.length - 1)];
                this.reconnectAttempts++;
                this.log(`Conexão fechada (${code}). Tentativa ${this.reconnectAttempts}/${MAX_ATTEMPTS} em ${delay / 1000}s.`);
                this.scheduleStart(code === DisconnectReason.restartRequired ? 0 : delay);
            } else {
                this.fail('Reconexão automática esgotada. Nova tentativa em alguns minutos.');
            }
        }
    }

    fail(error) {
        this.log(error);
        this.io.emit('status', { sessionId: this.sessionId, connected: false, qr: null, error });
    }

    onMessages(sock, { type, messages }) {
        // 'append' são mensagens do próprio robô ou do histórico; só 'notify' é conversa ao vivo.
        if (type !== 'notify') return;
        for (const msg of messages) {
            const jid = msg.key.remoteJid;
            if (!jid || !msg.message || jid === 'status@broadcast' || jid.endsWith('@newsletter')) continue;
            const handler = msg.key.fromMe ? this.handlers.onManualReply : this.handlers.onMessage;
            // Sem await: uma conversa não espera a "digitação" de outra.
            Promise.resolve()
                .then(() => handler(sock, msg))
                .catch((err) => this.log(`Erro ao processar mensagem: ${err.message}`));
        }
    }

    notifyWebhook(event, data) {
        const config = this.getConfig();
        if (!config?.webhookEnabled || !config.webhookUrl) return;
        webhookDispatcher
            .dispatch(config.webhookUrl, { sessionId: this.sessionId, event, data }, config.apiExternalKey)
            .catch((err) => this.log(`Webhook não enfileirado: ${err.message}`));
    }

    getSocket() {
        return this.sock;
    }

    closeSocket() {
        const old = this.sock;
        this.sock = null;
        this.isConnected = false;
        try {
            old?.end(undefined);
        } catch {
            /* já estava fechado */
        }
    }

    clearAuth() {
        this.paired = false;
        fs.rmSync(this.authFolder, { recursive: true, force: true });
    }

    /** Encerra a conexão sem desvincular o aparelho. */
    stop() {
        this.stopped = true;
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
        this.closeSocket();
        this.qrCode = null;
    }

    /** Desvincula o aparelho e apaga as credenciais. */
    async logout() {
        this.stopped = true;
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
        if (this.isConnected) {
            await this.sock.logout().catch((err) => this.log(`Logout remoto falhou: ${err.message}`));
        }
        this.stop();
        this.clearAuth();
        this.reconnectAttempts = 0;
    }
}

module.exports = BaileysConnection;
