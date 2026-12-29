const fs = require('fs');
const path = require('path');
const sqlite3 = require('sqlite3');
const db = require('../db/database');
const { localDate } = require('../utils/dates');

const KEEP = 7;
const FILE = /^multbot-\d{4}-\d{2}-\d{2}\.sqlite$/;
const dir = path.join(path.dirname(db.path), 'backups');

/** Conexão própria: num banco grande, a cópia não pode segurar as conversas que usam a conexão principal. */
function copyTo(target) {
    return new Promise((resolve, reject) => {
        const source = new sqlite3.Database(db.path, sqlite3.OPEN_READONLY, (openError) => {
            if (openError) return reject(openError);
            source.run('VACUUM INTO ?', [target], (copyError) => source.close(() => (copyError ? reject(copyError) : resolve())));
        });
    });
}

/** Cópia diária e consistente do banco, feita com o sistema no ar. Guarda as sete mais recentes. */
async function run() {
    fs.mkdirSync(dir, { recursive: true });
    const target = path.join(dir, `multbot-${localDate()}.sqlite`);
    if (!fs.existsSync(target)) {
        const partial = `${target}.tmp`;
        fs.rmSync(partial, { force: true });
        await copyTo(partial);
        fs.renameSync(partial, target); // só vira backup depois de completo
    }
    for (const old of fs.readdirSync(dir).filter((f) => FILE.test(f)).sort().reverse().slice(KEEP)) {
        fs.rmSync(path.join(dir, old), { force: true });
    }
    return target;
}

async function maintenance() {
    const now = Date.now();
    await db.run('DELETE FROM automation_runs WHERE created_at < ?', [now - 31 * 86400000]);
    await db.run('DELETE FROM ai_events WHERE created_at < ?', [now - 180 * 86400000]);
    await db.run('DELETE FROM proactive_sends WHERE day < ?', [localDate(new Date(now - 40 * 86400000))]);
    return run();
}

module.exports = { run, maintenance, dir };
