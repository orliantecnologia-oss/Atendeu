const db = require('../db/database');
const chatHistory = require('./storage/chatHistory');

class ChatService {
    /**
     * Get list of chats where Bot has interacted or is paused.
     * @param {string} sessionId
     */
    async getBotActiveChats(sessionId) {
        try {
            // Select chats that have at least one message from 'assistant' OR are paused in leads
            const sql = `
                SELECT 
                    l.chat_id, 
                    l.name, 
                    l.profile_pic_url, 
                    l.bot_paused,
                    l.last_update,
                    (SELECT content FROM messages m WHERE m.session_id = l.session_id AND m.chat_id = l.chat_id ORDER BY timestamp DESC LIMIT 1) as last_message,
                    (SELECT timestamp FROM messages m WHERE m.session_id = l.session_id AND m.chat_id = l.chat_id ORDER BY timestamp DESC LIMIT 1) as last_message_time
                FROM leads l
                WHERE l.session_id = ?
                AND EXISTS (SELECT 1 FROM messages m WHERE m.session_id = l.session_id AND m.chat_id = l.chat_id)
                ORDER BY last_message_time DESC
            `;

            return await db.all(sql, [sessionId]);
        } catch (error) {
            console.error('[ChatService] Error getting bot chats:', error);
            throw error;
        }
    }

    /**
     * Toggle the paused status of the bot for a specific chat.
     * @param {string} chatId
     * @param {boolean} paused
     */
    async toggleBotPause(sessionId, chatId, paused) {
        try {
            await db.run('UPDATE leads SET bot_paused = ? WHERE session_id = ? AND chat_id = ?', [paused ? 1 : 0, sessionId, chatId]);
            return { success: true, chatId, paused };
        } catch (error) {
            console.error('[ChatService] Error toggling bot:', error);
            throw error;
        }
    }

    /**
     * Get messages for a specific chat.
     * @param {string} chatId
     * @param {number} limit
     */
    async getChatMessages(sessionId, chatId, limit = 100) {
        try {
            const rows = await db.all(
                'SELECT id, role, content, timestamp FROM messages WHERE session_id = ? AND chat_id = ? ORDER BY timestamp DESC, id DESC LIMIT ?',
                [sessionId, chatId, limit]
            );
            return rows.reverse();
        } catch (error) {
            console.error('[ChatService] Error getting messages:', error);
            throw error;
        }
    }
    /**
     * Send a message (Text, Media, Audio) via Baileys
     * @param {string} sessionId
     * @param {string} chatId
     * @param {any} content - Text string or Media Object/Buffer
     * @param {string} type - 'text', 'image', 'video', 'audio', 'document'
     * @param {Object} options - { caption, ptt, fileName, mimetype }
     * @param {Object} sessionManager - Instance injected from index.js
     */
    async sendMessage(sessionId, chatId, content, type = 'text', options = {}, sessionManager) {
        try {
            const session = sessionManager.getSession(sessionId);
            if (!session || !session.connection || !session.connection.isConnected) {
                throw Object.assign(new Error('Sessão desconectada ou inválida.'), { status: 409 });
            }

            const sock = session.connection.getSocket();
            if (!sock) throw new Error('Socket não inicializado.');

            let payload = {};
            let storedContent = '';

            switch (type) {
                case 'text':
                    payload = { text: content };
                    storedContent = content;
                    break;

                case 'image':
                    payload = {
                        image: typeof content === 'string' ? { url: content } : content,
                        caption: options.caption
                    };
                    storedContent = options.caption ? `[Imagem] ${options.caption}` : '[Imagem]';
                    break;

                case 'video':
                    payload = {
                        video: typeof content === 'string' ? { url: content } : content,
                        caption: options.caption,
                        gifPlayback: options.gifPlayback
                    };
                    storedContent = options.caption ? `[Vídeo] ${options.caption}` : '[Vídeo]';
                    break;

                case 'audio':
                    payload = {
                        audio: typeof content === 'string' ? { url: content } : content,
                        mimetype: options.ptt ? 'audio/mp4' : options.mimetype || 'audio/mp4',
                        ptt: options.ptt || false
                    };
                    storedContent = options.ptt ? '[Áudio Gravado]' : '[Áudio/Música]';
                    break;

                case 'document':
                    payload = {
                        document: typeof content === 'string' ? { url: content } : content,
                        mimetype: options.mimetype || 'application/octet-stream',
                        fileName: options.fileName || 'arquivo',
                        caption: options.caption
                    };
                    storedContent = `[Arquivo] ${options.fileName || 'Documento'}`;
                    break;

                default:
                    throw new Error('Tipo de mensagem desconhecido.');
            }

            // Send via Baileys
            const sentMsg = await sock.sendMessage(chatId, payload);

            // Persist to Database (History)
            // We save it as 'assistant' but maybe we should use 'system' or strict 'assistant'
            // Using 'assistant' maintains the chat flow appearance.
            await chatHistory.addMessage(sessionId, chatId, 'assistant', storedContent);

            return sentMsg;
        } catch (error) {
            console.error('[ChatService] Error sending message:', error);
            throw error;
        }
    }
}

module.exports = new ChatService();
