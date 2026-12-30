/** Respostas rápidas: textos prontos que o dono insere com "/" na conversa. */
const db = require('../db/database');
const { COMPANY } = require('./owner');

const MINE = '(session_id = ? OR session_id IS NULL)';
const fail = (status, message) => Object.assign(new Error(message), { status });
const clip = (value, max) => String(value ?? '').trim().slice(0, max);

const list = (sessionId) => db.all(`SELECT id, title, content, usage_count FROM quick_replies WHERE ${MINE} ORDER BY usage_count DESC, title`, [sessionId]);

/** Toda resposta pertence a uma categoria: é assim desde as primeiras versões do banco. */
async function category() {
    const row = await db.get('SELECT id FROM quick_reply_categories ORDER BY display_order, id LIMIT 1');
    return row?.id || (await db.run("INSERT INTO quick_reply_categories (company_id, name) VALUES (?, 'Geral')", [COMPANY])).id;
}

async function save(sessionId, id, { title, content }) {
    const reply = { title: clip(title, 60), content: clip(content, 3500) };
    if (!reply.title) throw fail(400, 'Dê um nome curto para a resposta.');
    if (!reply.content) throw fail(400, 'Escreva o texto da resposta.');
    if (id) {
        const { changes } = await db.run(`UPDATE quick_replies SET title = ?, content = ? WHERE id = ? AND ${MINE}`, [reply.title, reply.content, Number(id), sessionId]);
        if (!changes) throw fail(404, 'Resposta não encontrada.');
        return Number(id);
    }
    const created = await db.run('INSERT INTO quick_replies (category_id, title, content, session_id, company_id) VALUES (?, ?, ?, ?, ?)', [
        await category(), reply.title, reply.content, sessionId, COMPANY
    ]);
    return created.id;
}

const remove = (sessionId, id) => db.run(`DELETE FROM quick_replies WHERE id = ? AND ${MINE}`, [Number(id), sessionId]);
const used = (sessionId, id) => db.run(`UPDATE quick_replies SET usage_count = usage_count + 1 WHERE id = ? AND ${MINE}`, [Number(id), sessionId]);

module.exports = { list, save, remove, used };
