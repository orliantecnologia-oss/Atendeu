/** Prepara um ambiente isolado. Precisa ser o primeiro require de cada teste. */
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'multbot-test-'));
Object.assign(process.env, {
    USER_DATA_PATH: dir,
    NODE_ENV: 'production',
    TZ: 'America/Sao_Paulo',
    ALLOW_PRIVATE_URLS: '',
    MULTBOT_ENVIOS: path.join(dir, 'envios'),
    MULTBOT_DISPARO_MS: '3600000' // o teste dá cada passo
});
console.log = () => {};

// Nenhum teste fala com o WhatsApp de verdade.
const Connection = require('../services/baileys/connection');
Connection.prototype.start = async function () {};

const db = require('../db/database');
const { createApp } = require('../index');
const files = require('../services/agent/files');
const owner = require('../services/owner');
const handler = require('../services/baileys/messageHandler');

function fakeSock() {
    const sent = [];
    return {
        sent,
        user: { id: '5511900000000:3@s.whatsapp.net' },
        sendMessage: async (jid, content) => {
            sent.push({ jid, ...content });
            return { key: { id: `m${sent.length}-${jid}` } };
        },
        sendPresenceUpdate: async () => {},
        onWhatsApp: async (jid) => [{ exists: true, jid }]
    };
}

const incoming = (jid, text, extra = {}) => ({
    key: { remoteJid: jid, id: `in-${Math.random()}`, fromMe: false, ...extra },
    message: { conversation: text },
    messageTimestamp: Math.floor(Date.now() / 1000),
    pushName: 'Maria'
});

async function waitFor(check, timeout = 5000) {
    const end = Date.now() + timeout;
    for (;;) {
        const value = await check();
        if (value) return value;
        if (Date.now() > end) throw new Error('Tempo esgotado aguardando condição.');
        await new Promise((r) => setTimeout(r, 20));
    }
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Um MultBot inteiro com um WhatsApp de mentira. open() cria uma loja isolada; talk() faz o caminho completo:
 * a mensagem chega, o Muse lê e devolve o que o teste mandar.
 */
async function createWorld() {
    const app = createApp();
    const { bridge, sessionManager, panel, commands } = app;
    await db.ready;
    files.ensureFolders();
    await owner.ensureOwner();
    await sessionManager.createSession('principal');
    let people = 0;

    const open = (id, config = {}) => {
        const sock = fakeSock();
        if (id !== 'principal') sessionManager.sessions.set(id, { config: { id, name: id }, connection: {} });
        const session = sessionManager.getSession(id);
        Object.assign(session.connection, { isConnected: true, paired: true, sock, getSocket: () => sock });
        Object.assign(session.config, { active: true, audience: 'all', debounceMs: 5, typingDelay: false, crmActive: false, signature: '', ...config });
        return { id, sock, session, get config() { return session.config; } }; // salvar troca o objeto
    };
    /** A mensagem chega e a conversa segue o caminho dela, até a fila ou não. */
    const receive = async (shop, chat, text, extra) => {
        const message = typeof text === 'string' ? incoming(chat, text, extra) : text;
        await handler.handleMessage(shop.sock, message, shop.config, () => shop.config);
        await waitFor(() => !handler.isSettling());
        await pause(40);
        return message;
    };
    const next = async () => (await bridge.next()) || '';
    const refOf = (text) => text.match(/CONVERSA (\S+)/)?.[1];
    const talk = async (shop, chat, text, answer) => {
        await receive(shop, chat, text);
        const prompt = await next();
        const ref = refOf(prompt);
        return { prompt, ref, result: ref && answer !== undefined ? await commands('responder', [ref], answer) : null };
    };
    return {
        ...app, open, receive, next, talk, refOf,
        run: (command, args, input, attachments) => commands(command, args, input, attachments),
        op: (operation, args) => panel.run(operation, args),
        see: async (tela, ver = {}) => (await panel.run('estado', { ver: { tela, ...ver } })).dados,
        newChat: () => `55218${String(++people).padStart(8, '0')}@s.whatsapp.net`,
        bridge
    };
}

/** Uma mensagem já gravada, na hora que o teste precisar. */
const say = (id, chatId, role, content, at = Date.now(), extra = {}) =>
    db.run('INSERT INTO messages (session_id, chat_id, role, content, timestamp, author, source) VALUES (?, ?, ?, ?, ?, ?, ?)', [
        id, chatId, role, content, at, extra.author || (role === 'user' ? null : 'muse'), extra.source || null
    ]);

module.exports = { dir, db, files, fakeSock, incoming, waitFor, pause, say, createWorld };
