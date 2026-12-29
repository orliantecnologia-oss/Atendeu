const db = require('../db/database');
const notificationService = require('./notificationService');
const { isOpen } = require('../utils/schedule');

const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const ALERT_AFTER = 15 * MIN;

/** Conversas que correm o risco de morrer sem resposta, da mais urgente para a menos. Campanhas não contam como conversa. */
async function list(sessionId, now = Date.now()) {
    const rows = await db.all(
        `SELECT l.chat_id, l.name, l.temperature, l.sentiment, l.summary, l.status, l.bot_paused, l.last_message_from,
                l.needs_human_since, l.radar_dismissed_at,
                (SELECT MAX(timestamp) FROM messages m WHERE m.session_id = l.session_id AND m.chat_id = l.chat_id AND m.source IS NULL) AS last_at,
                (SELECT content FROM messages m WHERE m.session_id = l.session_id AND m.chat_id = l.chat_id AND m.source IS NULL ORDER BY timestamp DESC, id DESC LIMIT 1) AS last_message,
                (SELECT COUNT(*) FROM tasks t WHERE t.session_id = l.session_id AND t.chat_id = l.chat_id AND t.status = 'pending' AND t.due_date <= ?) AS overdue,
                (SELECT COUNT(*) FROM ai_gaps g WHERE g.session_id = l.session_id AND g.chat_id = l.chat_id AND g.status = 'open') AS gaps
         FROM leads l WHERE l.session_id = ? AND l.chat_id NOT LIKE '%@g.us' AND l.last_update >= ?`,
        [now, sessionId, now - 30 * DAY]
    );
    return rows
        .filter((r) => r.last_at && (!r.radar_dismissed_at || r.last_at > r.radar_dismissed_at))
        .map((r) => {
            const age = now - r.last_at;
            const reasons = [];
            const add = (type, score, text) => reasons.push({ type, score, text });
            const waitingSince = r.needs_human_since || (r.last_message_from === 'user' && age > 10 * MIN ? r.last_at : null);
            if (waitingSince && now - waitingSince < 14 * DAY) add('waiting', 100, 'Esperando uma pessoa responder');
            if (r.sentiment === 'angry' && age < 7 * DAY) add('angry', 80, 'Cliente insatisfeito');
            if (r.gaps) add('gap', 70, 'A IA prometeu confirmar uma informação');
            if (r.overdue) add('task', 60, r.overdue > 1 ? `${r.overdue} lembretes vencidos` : 'Lembrete vencido');
            const closed = String(r.status).startsWith('closed') || r.status === 'archived';
            if (!closed && r.last_message_from === 'bot' && ['hot', 'warm'].includes(r.temperature) && age > DAY) {
                add('cooling', r.temperature === 'hot' ? 50 : 30, r.temperature === 'hot' ? 'Lead quente esfriando' : 'Lead morno parado');
            }
            return { ...r, waitingSince, reasons: reasons.sort((a, b) => b.score - a.score) };
        })
        .filter((r) => r.reasons.length)
        .sort((a, b) => b.reasons[0].score - a.reasons[0].score || (a.waitingSince || a.last_at) - (b.waitingSince || b.last_at));
}

const dismiss = (sessionId, chatId) =>
    db.run('UPDATE leads SET radar_dismissed_at = ?, needs_human_since = NULL WHERE session_id = ? AND chat_id = ?', [Date.now(), sessionId, chatId]);

/** Avisa uma vez por espera quando um cliente com o robô pausado fica sem resposta. */
async function alertWaiting(sessionManager, now = Date.now()) {
    for (const [sessionId, { config }] of sessionManager.sessions) {
        if (!config.active || !isOpen(config.hours, new Date(now))) continue;
        const waiting = await db.all(
            `SELECT id, name, chat_id, COALESCE(needs_human_since, last_update) AS since FROM leads
             WHERE session_id = ? AND bot_paused = 1 AND chat_id NOT LIKE '%@g.us'
               AND (needs_human_since IS NOT NULL OR last_message_from = 'user')
               AND COALESCE(needs_human_since, last_update) BETWEEN ? AND ?
               AND COALESCE(waiting_alert_at, 0) < COALESCE(needs_human_since, last_update)`,
            [sessionId, now - DAY, now - ALERT_AFTER]
        );
        for (const lead of waiting) {
            await db.run('UPDATE leads SET waiting_alert_at = ? WHERE id = ?', [now, lead.id]);
            await notificationService.create(
                sessionId,
                'waiting',
                `${lead.name || lead.chat_id.split('@')[0]} espera resposta há ${Math.round((now - lead.since) / MIN)} minutos.`
            );
        }
    }
}

module.exports = { list, dismiss, alertWaiting };
