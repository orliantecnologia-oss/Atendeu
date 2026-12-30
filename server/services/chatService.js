const db = require('../db/database');
const chatHistory = require('./storage/chatHistory');
const crmService = require('./crmService');
const { formatPhone } = require('../utils/phone');

/** Envio direto, fora da fila do Muse: o que o dono escreve, sequências, automações, lembretes e mensagens agendadas. */
class ChatService {
    socket(sessionId, sessionManager) {
        const connection = sessionManager.getSession(sessionId)?.connection;
        const sock = connection?.isConnected && connection.getSocket();
        if (!sock) throw Object.assign(new Error('O WhatsApp está desconectado.'), { status: 503 });
        return sock;
    }

    /** Endereço de um número que ainda não tem conversa, conferido com o WhatsApp. */
    async openChat(sessionId, phone, sessionManager, name = '') {
        const [found] = (await this.socket(sessionId, sessionManager).onWhatsApp(`${phone}@s.whatsapp.net`)) || [];
        if (!found?.exists) throw Object.assign(new Error(`${formatPhone(phone)} não tem WhatsApp.`), { status: 404 });
        const chatId = found.jid?.endsWith('@s.whatsapp.net') ? found.jid : `${phone}@s.whatsapp.net`;
        await crmService.ensureContact(sessionId, chatId, name || phone); // entra no funil quando a pessoa responder
        return chatId;
    }

    /** source: marca o que não é conversa, como a pergunta da nota. */
    async sendText(sessionId, chatId, text, author, sessionManager, { source = null } = {}) {
        const sent = await this.socket(sessionId, sessionManager).sendMessage(chatId, { text });
        return chatHistory.addMessage(sessionId, chatId, 'assistant', text, { author, source, waId: sent?.key?.id });
    }

    /** item: arquivo já conferido e convertido por agent/files. */
    async sendFile(sessionId, chatId, item, caption, author, sessionManager) {
        const files = require('./agent/files');
        const sent = await this.socket(sessionId, sessionManager).sendMessage(chatId, files.payload(item, caption));
        return chatHistory.addMessage(sessionId, chatId, 'assistant', files.describe(item, caption), {
            author, waId: sent?.key?.id, media: item.file, waveform: item.waveform, seconds: item.seconds
        });
    }

    /** As últimas mensagens; com before, as anteriores a uma delas. */
    async getChatMessages(sessionId, chatId, limit = 100, before = null) {
        const cut = before && (await db.get('SELECT id, timestamp FROM messages WHERE id = ? AND session_id = ? AND chat_id = ?', [before, sessionId, chatId]));
        const rows = await db.all(
            `SELECT id, role, content, timestamp, media, author, source, status, waveform, seconds, transcript FROM messages
             WHERE session_id = ? AND chat_id = ? ${cut ? 'AND (timestamp < ? OR (timestamp = ? AND id < ?))' : ''}
             ORDER BY timestamp DESC, id DESC LIMIT ?`,
            [sessionId, chatId, ...(cut ? [cut.timestamp, cut.timestamp, cut.id] : []), limit]
        );
        return rows.reverse();
    }
}

module.exports = new ChatService();
