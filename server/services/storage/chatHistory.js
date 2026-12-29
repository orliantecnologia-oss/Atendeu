const db = require('../../db/database');

class ChatHistoryService {
    /** Últimas mensagens da conversa, em ordem cronológica. */
    async getHistory(sessionId, chatId, limit = 20) {
        const rows = await db.all(
            'SELECT role, content, timestamp FROM messages WHERE session_id = ? AND chat_id = ? ORDER BY timestamp DESC, id DESC LIMIT ?',
            [sessionId, chatId, limit]
        );
        return rows.reverse();
    }

    async count(sessionId, chatId) {
        const row = await db.get('SELECT COUNT(*) AS total FROM messages WHERE session_id = ? AND chat_id = ?', [sessionId, chatId]);
        return row.total;
    }

    /** Campanha: a IA precisa saber o que foi enviado, mas isso não conta como resposta ao cliente. */
    async addCampaignMessage(sessionId, chatId, content) {
        await db.run("INSERT INTO messages (session_id, chat_id, role, content, timestamp, source) VALUES (?, ?, 'assistant', ?, ?, 'campaign')", [
            sessionId, chatId, content, Date.now()
        ]);
    }

    async addMessage(sessionId, chatId, role, content) {
        const now = Date.now();
        await db.run('INSERT INTO messages (session_id, chat_id, role, content, timestamp) VALUES (?, ?, ?, ?, ?)', [
            sessionId, chatId, role, content, now
        ]);
        // A recuperação de inativos depende de saber quem falou por último.
        await db.run('UPDATE leads SET last_message_from = ?, last_update = ? WHERE session_id = ? AND chat_id = ?', [
            role === 'user' ? 'user' : 'bot', now, sessionId, chatId
        ]);
    }
}

module.exports = new ChatHistoryService();
