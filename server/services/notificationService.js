const db = require('../db/database');

class NotificationService {
    constructor() {
        this.io = null;
    }

    setIo(io) {
        this.io = io;
    }

    async create(sessionId, type, message) {
        if (type === 'ai_error') {
            // Com a IA fora do ar, cada cliente geraria o mesmo aviso.
            const recent = await db.get('SELECT * FROM notifications WHERE session_id = ? AND type = ? AND message = ? AND is_read = 0 AND created_at > ?', [
                sessionId, type, message, Date.now() - 3600000
            ]);
            if (recent) return recent;
        }
        const id = `notif_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
        const notif = { id, session_id: sessionId, type, message, is_read: 0, created_at: Date.now() };

        await db.run(
            'INSERT INTO notifications (id, session_id, type, message, is_read, created_at) VALUES (?, ?, ?, ?, ?, ?)',
            [id, sessionId, type, message, 0, Date.now()]
        );

        if (this.io) {
            this.io.emit('notification', {
                sessionId,
                type,
                message,
                notification: notif
            });
        }

        return notif;
    }

    async getUnread(sessionId) {
        return await db.all(
            'SELECT * FROM notifications WHERE session_id = ? AND is_read = 0 ORDER BY created_at DESC',
            [sessionId]
        );
    }

    async getAllUnread(sessionIds) {
        if (!sessionIds.length) return [];
        const marks = sessionIds.map(() => '?').join(',');
        return await db.all(
            `SELECT * FROM notifications WHERE is_read = 0 AND session_id IN (${marks}) ORDER BY created_at DESC LIMIT 50`,
            sessionIds
        );
    }

    async markAllAsReadGlobal(sessionIds) {
        for (const id of sessionIds) await this.markAllAsRead(id);
        return true;
    }

    async markAsRead(id) {
        await db.run('UPDATE notifications SET is_read = 1 WHERE id = ?', [id]);
        return true;
    }

    async markAllAsRead(sessionId) {
        await db.run('UPDATE notifications SET is_read = 1 WHERE session_id = ?', [sessionId]);
        return true;
    }

    // --- TASKS ---
    async getTasks(sessionId) {
        return await db.all(
            'SELECT * FROM tasks WHERE session_id = ? AND status = ? ORDER BY due_date ASC',
            [sessionId, 'pending']
        );
    }

    async completeTask(id) {
        await db.run("UPDATE tasks SET status = 'completed' WHERE id = ?", [id]);
        return true;
    }
}

module.exports = new NotificationService();
