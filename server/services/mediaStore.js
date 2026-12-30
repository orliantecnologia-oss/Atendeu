/** Arquivos recebidos e enviados: ficam alguns dias para o Muse ouvir e ver, e para o dono abrir no painel. */
const fs = require('fs');
const path = require('path');
const pino = require('pino');
const db = require('../db/database');
const { DATA_DIR } = require('../config');
const { proxyAgent } = require('../utils/proxy');
const { localDate } = require('../utils/dates');

const DIR = path.join(DATA_DIR, 'midia');
const KEEP_DAYS = 30;
const MB = 1024 * 1024;
const MAX_BYTES = 16 * MB;
const MAX_TOTAL = 600 * MB;
const PART = 64 * 1024;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MIME = {
    ogg: 'audio/ogg', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
    mp4: 'video/mp4', pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
};

async function download(sock, msg) {
    const { downloadMediaMessage } = await import('@whiskeysockets/baileys');
    const agent = proxyAgent();
    return downloadMediaMessage(msg, 'buffer', agent ? { agent } : {}, {
        logger: pino({ level: 'silent' }),
        reuploadRequest: sock.updateMediaMessage
    });
}

/** Devolve o caminho, ou null se não deu para guardar. */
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

/** Um pedaço do arquivo, para o painel montar: o Espaço limita o tamanho de cada resposta. */
function read(file, part = 0) {
    const real = path.resolve(String(file || ''));
    const relative = path.relative(DIR, real);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || !fs.existsSync(real)) return null;
    const { size } = fs.statSync(real);
    const parts = Math.max(1, Math.ceil(size / PART));
    const index = Math.min(Math.max(Math.floor(Number(part)) || 0, 0), parts - 1);
    const buffer = Buffer.alloc(Math.min(PART, size - index * PART));
    const handle = fs.openSync(real, 'r');
    try {
        fs.readSync(handle, buffer, 0, buffer.length, index * PART);
    } finally {
        fs.closeSync(handle);
    }
    return { tipo: MIME[path.extname(real).slice(1).toLowerCase()] || 'application/octet-stream', tamanho: size, parte: index, partes: parts, dados: buffer.toString('base64') };
}

const exists = (file) => !!file && fs.existsSync(file);

/** O desenho da onda que o WhatsApp manda junto: 64 alturas de 0 a 100. */
function packWaveform(bytes) {
    if (!bytes?.length) return null;
    return Buffer.from(Uint8Array.from(bytes, (n) => Math.min(100, n))).toString('base64');
}

/** Apaga os arquivos de um contato removido a pedido. */
async function forget(sessionId, chatId) {
    const rows = await db.all('SELECT media FROM messages WHERE session_id = ? AND chat_id = ? AND media IS NOT NULL', [sessionId, chatId]);
    for (const { media } of rows) if (!path.relative(DIR, media).startsWith('..')) fs.rmSync(media, { force: true });
}

const sizeOf = (dir) => fs.readdirSync(dir).reduce((sum, name) => sum + fs.statSync(path.join(dir, name)).size, 0);

/** Apaga os dias antigos e, se ainda ocupar demais, os mais velhos entre os que sobraram. */
function clean(now = Date.now(), days = KEEP_DAYS) {
    if (!fs.existsSync(DIR)) return;
    const limit = localDate(new Date(now - days * 86400000));
    const kept = [];
    for (const day of fs.readdirSync(DIR).filter((d) => DAY.test(d)).sort()) {
        const dir = path.join(DIR, day);
        if (day < limit) fs.rmSync(dir, { recursive: true, force: true });
        else kept.push({ dir, size: sizeOf(dir) });
    }
    let total = kept.reduce((sum, d) => sum + d.size, 0);
    while (total > MAX_TOTAL && kept.length > 1) {
        const oldest = kept.shift();
        fs.rmSync(oldest.dir, { recursive: true, force: true });
        total -= oldest.size;
    }
}

function usage() {
    if (!fs.existsSync(DIR)) return 0;
    return fs.readdirSync(DIR).filter((d) => DAY.test(d)).reduce((sum, day) => sum + sizeOf(path.join(DIR, day)), 0);
}

module.exports = { DIR, download, save, read, exists, packWaveform, forget, clean, usage };
