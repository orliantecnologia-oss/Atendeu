const db = require('../../db/database');

class ChatHistoryService {
    /** Últimas mensagens da conversa, em ordem cronológica. */
    async getHistory(sessionId, chatId, limit = 20) {
        const rows = await db.all(
            'SELECT id, role, content, timestamp, media FROM messages WHERE session_id = ? AND chat_id = ? ORDER BY timestamp DESC, id DESC LIMIT ?',
            [sessionId, chatId, limit]
        );
        return rows.reverse();
    }

    async count(sessionId, chatId) {
        const row = await db.get('SELECT COUNT(*) AS total FROM messages WHERE session_id = ? AND chat_id = ?', [sessionId, chatId]);
        return row.total;
    }

    /** O WhatsApp pode entregar a mesma mensagem de novo quando a conexão volta. */
    async has(sessionId, waId) {
        return !!waId && !!(await db.get('SELECT 1 FROM messages WHERE session_id = ? AND wa_id = ?', [sessionId, waId]));
    }

    /** Campanha: a IA precisa saber o que foi enviado, mas isso não conta como resposta ao cliente. */
    async addCampaignMessage(sessionId, chatId, content) {
        await db.run("INSERT INTO messages (session_id, chat_id, role, content, timestamp, source) VALUES (?, ?, 'assistant', ?, ?, 'campaign')", [
            sessionId, chatId, content, Date.now()
        ]);
    }

    /** at: hora em que foi enviada, que pode ser bem antes de chegar aqui; waId: código no WhatsApp; media: arquivo salvo. */
    async addMessage(sessionId, chatId, role, content, { at = Date.now(), waId = null, media = null } = {}) {
        await db.run('INSERT INTO messages (session_id, chat_id, role, content, timestamp, wa_id, media) VALUES (?, ?, ?, ?, ?, ?, ?)', [
            sessionId, chatId, role, content, at, waId, media
        ]);
        // A recuperação de inativos depende de saber quem falou por último.
        await db.run('UPDATE leads SET last_message_from = ?, last_update = ? WHERE session_id = ? AND chat_id = ?', [
            role === 'user' ? 'user' : 'bot', at, sessionId, chatId
        ]);
    }
}

module.exports = new ChatHistoryService();
