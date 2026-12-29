const { randomUUID } = require('crypto');
const db = require('../db/database');
const { similarity } = require('../utils/text');

const MAX_AI_NOTES = 20;

/** Memória do contato: fatos que continuam valendo depois que a conversa sai do histórico curto da IA. */
const list = (sessionId, chatId, limit = 50) =>
    db.all('SELECT id, author, content, created_at FROM contact_notes WHERE session_id = ? AND chat_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?', [
        sessionId, chatId, limit
    ]);

async function add(sessionId, chatId, content, author = 'human') {
    // Colchetes duplos são a sintaxe dos comandos: um cliente não pode plantar um comando na memória.
    const text = String(content || '').replace(/[[\]]{2,}/g, '').replace(/\s+/g, ' ').trim().slice(0, 500);
    if (!text) throw Object.assign(new Error('Escreva a anotação.'), { status: 400 });
    const notes = await list(sessionId, chatId, 200);
    if (author === 'ai') {
        const old = notes.find((n) => n.author === 'ai' && similarity(n.content, text) >= 0.8);
        // A versão mais nova do mesmo fato substitui a antiga ("prefere manhã" -> "prefere tarde").
        if (old) await db.run('DELETE FROM contact_notes WHERE id = ?', [old.id]);
        for (const extra of notes.filter((n) => n.author === 'ai' && n !== old).slice(MAX_AI_NOTES - 1)) {
            await db.run('DELETE FROM contact_notes WHERE id = ?', [extra.id]);
        }
    }
    const note = { id: randomUUID(), author, content: text, created_at: Date.now() };
    await db.run('INSERT INTO contact_notes (id, session_id, chat_id, author, content, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
        note.id, sessionId, chatId, author, text, note.created_at
    ]);
    return note;
}

const remove = (sessionId, chatId, id) =>
    db.run('DELETE FROM contact_notes WHERE id = ? AND session_id = ? AND chat_id = ?', [id, sessionId, chatId]);

/** Da mais antiga para a mais nova, como a IA lê. */
const format = (notes) => [...notes].reverse().map((n) => `- ${n.content}`).join('\n');
const forPrompt = async (sessionId, chatId) => format(await list(sessionId, chatId, 15));

module.exports = { list, add, remove, format, forPrompt };
