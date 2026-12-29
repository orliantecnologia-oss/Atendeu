const { createHash } = require('crypto');
const db = require('../db/database');

/** Contatos apagados a pedido: guarda só um código do número, para não voltarem a receber campanhas. */
const hash = (chatId) => createHash('sha256').update(String(chatId)).digest('hex');

const add = (sessionId, chatId) =>
    db.run('INSERT OR IGNORE INTO suppressed_contacts (session_id, contact_hash, created_at) VALUES (?, ?, ?)', [sessionId, hash(chatId), Date.now()]);
const remove = (sessionId, chatId) => db.run('DELETE FROM suppressed_contacts WHERE session_id = ? AND contact_hash = ?', [sessionId, hash(chatId)]);
const has = async (sessionId, chatId) =>
    !!(await db.get('SELECT 1 FROM suppressed_contacts WHERE session_id = ? AND contact_hash = ?', [sessionId, hash(chatId)]));

module.exports = { add, remove, has };
