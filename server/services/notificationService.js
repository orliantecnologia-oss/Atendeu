const { randomUUID } = require('crypto');
const db = require('../db/database');

/** Avisos do sino e lembretes do dono. */
class NotificationService {
    async create(sessionId, type, message, chatId = null) {
        // O mesmo aviso, ainda não lido, não se repete a cada mensagem.
        const recent = await db.get(
            'SELECT 1 FROM notifications WHERE session_id = ? AND type = ? AND message = ? AND is_read = 0 AND created_at > ?',
            [sessionId, type, message, Date.now() - 3600000]
        );
        if (recent) return;
        await db.run('INSERT INTO notifications (id, session_id, type, message, chat_id, is_read, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)', [
            `notif_${randomUUID()}`, sessionId, type, message, chatId, Date.now()
        ]);
    }

    getUnread(sessionId, limit = 40) {
        return db.all('SELECT * FROM notifications WHERE session_id = ? AND is_read = 0 ORDER BY created_at DESC, rowid DESC LIMIT ?', [sessionId, limit]);
    }

    markAsRead(sessionId, id) {
        return db.run('UPDATE notifications SET is_read = 1 WHERE id = ? AND session_id = ?', [id, sessionId]);
    }

    markAllAsRead(sessionId) {
        return db.run('UPDATE notifications SET is_read = 1 WHERE session_id = ? AND is_read = 0', [sessionId]);
    }

    getTasks(sessionId) {
        return db.all("SELECT * FROM tasks WHERE session_id = ? AND status = 'pending' ORDER BY due_date", [sessionId]);
    }

    async addTask(sessionId, chatId, title, due) {
        const id = `task_${randomUUID()}`;
        await db.run("INSERT INTO tasks (id, session_id, chat_id, title, due_date, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)", [
            id, sessionId, chatId || null, title, due, Date.now()
        ]);
        return id;
    }

    completeTask(sessionId, id) {
        return db.run("UPDATE tasks SET status = 'completed' WHERE id = ? AND session_id = ?", [id, sessionId]);
    }
}

module.exports = new NotificationService();
