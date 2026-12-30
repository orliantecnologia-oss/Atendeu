const db = require('../../db/database');

class ChatHistoryService {
    /** Últimas mensagens da conversa, em ordem cronológica. */
    async getHistory(sessionId, chatId, limit = 20) {
        const rows = await db.all(
            'SELECT id, role, content, timestamp, media, transcript, author, source FROM messages WHERE session_id = ? AND chat_id = ? ORDER BY timestamp DESC, id DESC LIMIT ?',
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

    /** Campanha: o Muse precisa saber o que foi enviado, mas isso não conta como resposta ao contato. */
    addCampaignMessage(sessionId, chatId, content, extra = {}) {
        return this.insert(sessionId, chatId, 'assistant', content, { ...extra, author: 'campanha', source: 'campaign' });
    }

    /**
     * at: hora em que foi enviada, que pode ser bem antes de chegar aqui; waId: código no WhatsApp; media: arquivo salvo;
     * author: quem escreveu a resposta (muse, dono ou sistema); waveform e seconds: desenho e duração do áudio.
     */
    async addMessage(sessionId, chatId, role, content, extra = {}) {
        const { at = Date.now() } = extra;
        const { id } = await this.insert(sessionId, chatId, role, content, { ...extra, author: role === 'user' ? null : extra.author || 'sistema' });
        // A recuperação de inativos depende de saber quem falou por último.
        await db.run('UPDATE leads SET last_message_from = ?, last_update = ? WHERE session_id = ? AND chat_id = ?', [
            role === 'user' ? 'user' : 'bot', at, sessionId, chatId
        ]);
        return id;
    }

    insert(sessionId, chatId, role, content, { at = Date.now(), waId = null, media = null, author = null, source = null, waveform = null, seconds = null }) {
        return db.run(
            `INSERT INTO messages (session_id, chat_id, role, content, timestamp, wa_id, media, author, source, waveform, seconds, status)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [sessionId, chatId, role, content, at, waId, media, author, source, waveform, seconds, role === 'user' ? null : 1]
        );
    }

    /** O que foi dito num áudio, escrito por quem ouviu (o Muse). */
    transcribe(sessionId, chatId, id, text) {
        const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 4000);
        if (!clean || !/^\d+$/.test(id || '')) return;
        return db.run('UPDATE messages SET transcript = ? WHERE id = ? AND session_id = ? AND chat_id = ? AND media IS NOT NULL', [clean, Number(id), sessionId, chatId]);
    }

    /** O recibo só anda para a frente: "entregue" pode chegar depois de "lida". */
    async receipt(sessionId, waId, status) {
        await db.run('UPDATE messages SET status = ? WHERE session_id = ? AND wa_id = ? AND (COALESCE(status, 1) < ? OR ? = 0)', [status, sessionId, waId, status, status]);
        await db.run('UPDATE disparo_contatos SET receipt = ? WHERE wa_id = ? AND (COALESCE(receipt, 0) < ? OR ? = 0)', [status, waId, status, status]);
    }
}

module.exports = new ChatHistoryService();
