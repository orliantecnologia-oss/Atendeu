/** Links de entrada: wa.me com um texto pronto. Quem chega por ele ganha uma etiqueta, e o dono sabe de onde veio. */
const { randomUUID } = require('crypto');
const db = require('../db/database');
const crmService = require('./crmService');
const { publish } = require('./events');
const { fold } = require('../utils/text');

const invalid = (message) => Object.assign(new Error(message), { status: 400 });
const clip = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

const list = (sessionId, since = 0) =>
    db.all(
        `SELECT l.*, (SELECT COUNT(*) FROM entry_hits h WHERE h.link_id = l.id AND h.created_at >= ?) AS hits,
            (SELECT COUNT(*) FROM entry_hits h WHERE h.link_id = l.id AND h.is_new = 1 AND h.created_at >= ?) AS fresh
         FROM entry_links l WHERE l.session_id = ? ORDER BY l.created_at DESC`,
        [since, since, sessionId]
    );

async function save(sessionId, id, input) {
    const link = { name: clip(input?.name, 60), message: clip(input?.message, 300), tag: clip(input?.tag, 40) || null };
    if (!link.name) throw invalid('Dê um nome para o link, como "Instagram".');
    if (link.message.length < 4) throw invalid('Escreva a mensagem que a pessoa vai enviar ao abrir o link.');
    const twin = (await list(sessionId)).find((l) => l.id !== id && fold(l.message) === fold(link.message));
    if (twin) throw invalid(`O link "${twin.name}" já usa esta mensagem. Mude uma palavra, para eu saber de onde cada pessoa veio.`);
    if (id) {
        const { changes } = await db.run('UPDATE entry_links SET name = ?, message = ?, tag = ? WHERE id = ? AND session_id = ?', [link.name, link.message, link.tag, id, sessionId]);
        if (!changes) throw Object.assign(new Error('Link não encontrado.'), { status: 404 });
        return id;
    }
    id = randomUUID().slice(0, 8);
    await db.run('INSERT INTO entry_links (id, session_id, name, message, tag, created_at) VALUES (?, ?, ?, ?, ?, ?)', [id, sessionId, link.name, link.message, link.tag, Date.now()]);
    return id;
}

async function remove(sessionId, id) {
    const { changes } = await db.run('DELETE FROM entry_links WHERE id = ? AND session_id = ?', [id, sessionId]);
    if (changes) await db.run('DELETE FROM entry_hits WHERE link_id = ?', [id]);
}

/** A primeira linha da pessoa é o texto de um link? Ela pode ter escrito mais alguma coisa depois. */
async function match(sessionId, chatId, text, isNew) {
    const said = fold(text);
    if (said.length < 4) return;
    const links = await db.all('SELECT * FROM entry_links WHERE session_id = ?', [sessionId]);
    const link = links.filter((l) => said.startsWith(fold(l.message))).sort((a, b) => b.message.length - a.message.length)[0];
    if (!link) return;
    await db.run('INSERT INTO entry_hits (link_id, session_id, chat_id, is_new, created_at) VALUES (?, ?, ?, ?, ?)', [link.id, sessionId, chatId, isNew ? 1 : 0, Date.now()]);
    if (link.tag) await crmService.addTag(sessionId, chatId, link.tag);
    publish('link_used', sessionId, chatId, { link: link.id });
}

module.exports = { list, save, remove, match };
