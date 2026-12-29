/** Prepara um ambiente isolado. Precisa ser o primeiro require de cada teste. */
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'multbot-test-'));
Object.assign(process.env, {
    USER_DATA_PATH: dir,
    MASTER_ADMIN_EMAIL: 'master@test.local',
    LOG_LEVEL: 'silent',
    NODE_ENV: 'production',
    JWT_SECRET: 'segredo-somente-para-testes-automatizados-1234',
    TZ: 'America/Sao_Paulo',
    MULTBOT_DESKTOP: '',
    ALLOW_PRIVATE_URLS: ''
});
console.log = () => {};

// Nenhum teste fala com o WhatsApp de verdade.
const Connection = require('../services/baileys/connection');
Connection.prototype.start = async function () {};

const db = require('../db/database');

function fakeSock() {
    const sent = [];
    return {
        sent,
        sendMessage: async (jid, content) => {
            sent.push({ jid, ...content });
            return { key: { id: `m${sent.length}` } };
        },
        sendPresenceUpdate: async () => {}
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

module.exports = { dir, db, fakeSock, incoming, waitFor };
