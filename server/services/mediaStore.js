const fs = require('fs');
const path = require('path');
const pino = require('pino');
const { DATA_DIR } = require('../config');
const { proxyAgent } = require('../utils/proxy');
const { localDate } = require('../utils/dates');

const DIR = path.join(DATA_DIR, 'midia');
const KEEP_DAYS = 7;
const MAX_BYTES = 16 * 1024 * 1024;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

async function download(sock, msg) {
    const { downloadMediaMessage } = await import('@whiskeysockets/baileys');
    const agent = proxyAgent();
    return downloadMediaMessage(msg, 'buffer', agent ? { agent } : {}, {
        logger: pino({ level: 'silent' }),
        reuploadRequest: sock.updateMediaMessage
    });
}

/** Guarda o arquivo recebido por alguns dias, para o agente ouvir ou ver. Devolve o caminho, ou null se não deu. */
async function save(sock, msg, { size, extension }) {
    if (Number(size) > MAX_BYTES) return null;
    try {
        const dir = path.join(DIR, localDate());
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        // O nome vem do código da mensagem, nunca do remetente.
        const file = path.join(dir, `${String(msg.key.id).replace(/[^\w-]/g, '').slice(0, 60)}.${extension}`);
        fs.writeFileSync(file, await download(sock, msg), { mode: 0o600 });
        return file;
    } catch (err) {
        console.error('[Mídia] Não baixou:', err.message);
        return null;
    }
}

function clean(now = Date.now()) {
    if (!fs.existsSync(DIR)) return;
    const limit = localDate(new Date(now - KEEP_DAYS * 86400000));
    for (const day of fs.readdirSync(DIR)) {
        if (DAY.test(day) && day < limit) fs.rmSync(path.join(DIR, day), { recursive: true, force: true });
    }
}

module.exports = { DIR, download, save, clean };
