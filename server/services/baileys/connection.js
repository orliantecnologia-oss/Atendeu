const pino = require('pino');
const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');
const webhookDispatcher = require('../webhookDispatcher');
const { DATA_DIR } = require('../../config');
const { proxyAgent } = require('../../utils/proxy');
const pulse = require('../../utils/pulse');

const BACKOFF_MS = [1000, 2000, 5000, 10000, 15000, 20000, 30000];
const MAX_ATTEMPTS = 10;
const MAX_NEW_ROUNDS = 2; // sem vínculo, cada rodada mostra vários QR Codes por uns 2 minutos
const MAX_AGE_MS = 7 * 86400000;

const logger = pino({ level: 'silent' });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const httpError = (status, message) => Object.assign(new Error(message), { status });

let cachedVersion = null;
/**
 * Versão do WhatsApp Web: uma antiga demais é recusada. Vem do próprio web.whatsapp.com, que a máquina já precisa alcançar;
 * sem resposta, vale a que veio na biblioteca.
 */
async function getVersion(baileys, agent) {
    if (cachedVersion && Date.now() - cachedVersion.at < 6 * 3600 * 1000) return cachedVersion.version;
    const result = await Promise.race([baileys.fetchLatestWaWebVersion(agent ? { agent } : {}).catch(() => null), sleep(8000)]);
    if (!result?.isLatest) return undefined;
    cachedVersion = { version: result.version, at: Date.now() };
    return result.version;
}

/** Momento em que a mensagem foi enviada, em milissegundos. */
function sentAt(msg) {
    const raw = msg.messageTimestamp;
    const seconds = typeof raw === 'object' && raw !== null ? (raw.toNumber?.() ?? raw.low) : Number(raw);
    return seconds > 0 ? Math.min(seconds * 1000, Date.now()) : Date.now();
}

// Recibo do WhatsApp -> 1 enviada, 2 entregue, 3 lida; 0 não saiu.
const RECEIPT = { 0: 0, 2: 1, 3: 2, 4: 3, 5: 3 };

class BaileysConnection {
    /** @param {{ onMessage: Function, onManualReply: Function, onReceipt?: Function, onLoggedOut?: Function }} handlers */
    constructor(handlers, sessionId, getConfig) {
        this.handlers = handlers;
        this.sessionId = sessionId;
        this.getConfig = getConfig;
        this.authFolder = path.join(DATA_DIR, 'auth_info_baileys', `session_${sessionId}`);
        this.sock = null;
        this.isConnected = false;
        this.caughtUp = false; // já recebeu o que chegou enquanto estava fora do ar
        this.qrCode = null;
        this.pairing = null; // { code, phone } enquanto o código de 8 letras vale
        this.reconnectAttempts = 0;
        this.reconnectTimer = null;
        this.starting = false;
        this.stopped = false;
        this.paired = false; // vinculado a um celular, mesmo que desconectado agora
        this.offeredQr = false; // o WhatsApp respondeu nesta tentativa
        this.lastError = null;
        this.lanes = new Map(); // conversa -> última mensagem em processamento
    }

    /** Há uma conexão em andamento ou uma tentativa já agendada? */
    get isBusy() {
        return this.starting || this.isConnected || !!this.qrCode || !!this.reconnectTimer || !!this.sock;
    }

    hasCredentials() {
        return fs.existsSync(path.join(this.authFolder, 'creds.json'));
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

    /** Depois de uma suspensão a conexão parece viva, mas não entrega nada por até meio minuto. */
    reconnect(reason) {
        if (!this.paired || this.stopped || this.starting) return;
        this.log(`Reconectando: ${reason}.`);
        this.closeSocket();
        this.reconnectAttempts = 0;
        this.scheduleStart(0);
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
            this.offeredQr = false;
            this.paired = !!state.creds.account; // creds.me já existe quando o código de pareamento só foi pedido
            const agent = proxyAgent();
            const version = await getVersion(baileys, agent);
            if (this.stopped) return;

            const sock = baileys.makeWASocket({
                ...(version ? { version } : {}),
                ...(agent ? { agent, fetchAgent: agent } : {}),
                logger,
                auth: state,
                browser: baileys.Browsers.appropriate('Chrome'),
                markOnlineOnConnect: false,
                syncFullHistory: false,
                emitOwnEvents: false // sem isto, a resposta do robô voltaria como se o dono a tivesse digitado
            });
            this.sock = sock;
            sock.ev.on('creds.update', saveCreds);
            sock.ev.on('connection.update', (update) => {
                if (sock === this.sock) this.onConnectionUpdate(update, baileys.DisconnectReason);
            });
            sock.ev.on('messages.upsert', (event) => {
                if (sock === this.sock) this.onMessages(sock, event);
            });
            sock.ev.on('messages.update', (updates) => this.onReceipts(updates));
        } finally {
            this.starting = false;
        }
    }

    onConnectionUpdate({ connection, lastDisconnect, qr, receivedPendingNotifications }, DisconnectReason) {
        if (qr || connection) {
            this.notifyWebhook(qr ? 'qr_code_generated' : 'connection_update', {
                status: connection || 'awaiting_scan',
                qr: qr || null,
                details: lastDisconnect?.error?.message || null
            });
        }
        if (receivedPendingNotifications) this.caughtUp = true;

        if (qr) {
            this.offeredQr = true;
            QRCode.toDataURL(qr)
                .then((url) => {
                    if (this.stopped || this.isConnected) return;
                    this.qrCode = url;
                    pulse.bump();
                })
                .catch((err) => this.log(`Erro ao gerar QR Code: ${err.message}`));
        }

        if (connection === 'open') {
            this.log('Conectado.');
            this.isConnected = true;
            this.paired = true;
            this.reconnectAttempts = 0;
            this.qrCode = null;
            this.pairing = null;
            this.lastError = null;
            this.connectedAt = Date.now();
            pulse.bump();
        }

        if (connection === 'close') {
            const code = lastDisconnect?.error?.output?.statusCode;
            this.sock = null;
            this.isConnected = false;
            this.caughtUp = false;
            this.qrCode = null;
            pulse.bump();
            if (this.stopped) return;

            if (code === DisconnectReason.restartRequired) {
                this.scheduleStart(0); // o celular acabou de aceitar o vínculo
            } else if (code === DisconnectReason.loggedOut) {
                const wasPaired = this.paired;
                this.stop();
                this.clearAuth();
                this.fail('O WhatsApp foi desvinculado pelo celular. Conecte de novo.');
                if (wasPaired) this.handlers.onLoggedOut?.();
            } else if (code === DisconnectReason.connectionReplaced) {
                // Reconectar aqui criaria uma disputa infinita com o outro servidor.
                this.stopped = true;
                this.fail('Este número foi conectado em outro lugar. Reinicie a sessão para usá-la aqui.');
            } else if (!this.paired && (this.pairing || this.reconnectAttempts + 1 >= MAX_NEW_ROUNDS)) {
                // Sem ninguém com o celular na mão, gerar códigos para sempre só chama a atenção do WhatsApp.
                this.stop();
                this.clearAuth();
                this.fail(
                    this.offeredQr
                        ? 'O código para conectar venceu. Peça outro quando estiver com o celular na mão.'
                        : `Não consegui falar com o WhatsApp (${lastDisconnect?.error?.message || code}). Confira se esta máquina alcança web.whatsapp.com.`
                );
            } else if (this.reconnectAttempts < MAX_ATTEMPTS) {
                const delay = BACKOFF_MS[Math.min(this.reconnectAttempts, BACKOFF_MS.length - 1)];
                this.reconnectAttempts++;
                this.log(`Conexão fechada (${code}). Tentativa ${this.reconnectAttempts}/${MAX_ATTEMPTS} em ${delay / 1000}s.`);
                this.scheduleStart(delay);
            } else {
                this.fail('Reconexão automática esgotada. Nova tentativa em alguns minutos.');
            }
        }
    }

    fail(error) {
        this.log(error);
        this.lastError = error;
        pulse.bump();
    }

    /**
     * Código de 8 letras para vincular sem câmera, em WhatsApp > Aparelhos conectados > Conectar com número de telefone.
     * Quem opera por conversa (o Muse) consegue ditar o código; um QR Code venceria antes de chegar ao dono.
     */
    async pair(phone) {
        if (this.paired) throw httpError(409, 'O WhatsApp já está vinculado. Para trocar de número, desconecte antes.');
        this.stop();
        this.lastError = null;
        this.clearAuth(); // um pedido anterior deixa credenciais pela metade
        this.reconnectAttempts = 0;
        await this.start();
        // O WhatsApp só aceita o pedido depois de oferecer o primeiro QR Code.
        for (let i = 0; i < 150 && !this.qrCode; i++) {
            if (!this.sock && !this.isBusy) break;
            await sleep(200);
        }
        if (!this.qrCode) throw httpError(504, this.lastError || 'O WhatsApp não respondeu. Confira a internet desta máquina e tente de novo.');
        const code = await this.sock.requestPairingCode(phone);
        this.pairing = { code: `${code.slice(0, 4)}-${code.slice(4)}`, phone };
        pulse.bump();
        return this.pairing.code;
    }

    onMessages(sock, { type, messages }) {
        for (const msg of messages) {
            const jid = msg.key.remoteJid;
            if (!jid || !msg.message || jid === 'status@broadcast' || jid.endsWith('@newsletter')) continue;
            // 'append' são as mensagens que chegaram com o robô fora do ar, como quando a máquina dorme.
            if (type !== 'notify' && Date.now() - sentAt(msg) > MAX_AGE_MS) continue;
            const handler = msg.key.fromMe ? this.handlers.onManualReply : this.handlers.onMessage;
            this.inOrder(jid, () => handler(sock, msg));
        }
    }

    /** Entregue, lida ou recusada: é o WhatsApp que conta, algum tempo depois do envio. */
    onReceipts(updates) {
        for (const { key, update } of updates) {
            const receipt = RECEIPT[update?.status];
            if (!key?.fromMe || !key.id || receipt === undefined) continue;
            Promise.resolve(this.handlers.onReceipt?.(key.id, receipt)).catch((err) => this.log(`Recibo não gravado: ${err.message}`));
        }
    }

    /** Uma conversa não espera a outra, mas dentro dela a ordem importa: um áudio demora mais para baixar que um texto. */
    inOrder(jid, task) {
        const current = (this.lanes.get(jid) || Promise.resolve())
            .then(task)
            .catch((err) => this.log(`Erro ao processar mensagem: ${err.message}`))
            .finally(() => {
                if (this.lanes.get(jid) === current) this.lanes.delete(jid);
            });
        this.lanes.set(jid, current);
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
        this.caughtUp = false;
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
        this.pairing = null;
        pulse.bump();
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
module.exports.sentAt = sentAt;
