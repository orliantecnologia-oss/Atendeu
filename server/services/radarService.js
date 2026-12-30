const db = require('../db/database');
const notificationService = require('./notificationService');
const { isOpen } = require('../utils/schedule');

const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const ALERT_AFTER = 15 * MIN;
const LATE = 10 * MIN; // o Muse responde em segundos: passou disto, algo o segurou

/**
 * A conversa precisa do dono (SQL sobre leads l): pediram uma pessoa, há rascunho para aprovar, ou a última palavra é do
 * contato e o Muse está fora dela ou demorou. O que ele leu e dispensou, como um "obrigada", não conta.
 */
const needs = (now = Date.now()) => `(l.needs_human_since IS NOT NULL
    OR EXISTS (SELECT 1 FROM agent_queue q WHERE q.session_id = l.session_id AND q.chat_id = l.chat_id AND q.draft IS NOT NULL)
    OR (l.last_message_from = 'user' AND l.chat_id NOT LIKE '%@g.us' AND EXISTS (
        SELECT 1 FROM (SELECT MAX(m.id) AS id, MAX(m.timestamp) AS at FROM messages m WHERE m.session_id = l.session_id AND m.chat_id = l.chat_id AND m.role = 'user') u
        WHERE u.at BETWEEN ${now - 14 * DAY} AND ${now} AND u.at > COALESCE(l.radar_dismissed_at, 0) AND (l.bot_paused = 1 OR (u.at < ${now - LATE}
            AND NOT EXISTS (SELECT 1 FROM agent_queue q WHERE q.session_id = l.session_id AND q.chat_id = l.chat_id AND q.handled_id >= u.id))))))`;

/** Conversas que correm o risco de morrer sem resposta, da mais urgente para a menos. Campanhas não contam como conversa. */
async function list(sessionId, now = Date.now()) {
    const rows = await db.all(
        `SELECT l.chat_id, l.name,
                (SELECT COALESCE(kind, 'aberta') = 'aberta' FROM kanban_columns k WHERE k.id = l.status) AS stage_open, l.temperature, l.sentiment, l.summary, l.status, l.bot_paused, l.last_message_from,
                l.needs_human_since, l.radar_dismissed_at, ${needs(now)} AS needs,
                EXISTS (SELECT 1 FROM agent_queue q WHERE q.session_id = l.session_id AND q.chat_id = l.chat_id AND q.draft IS NOT NULL) AS draft,
                (SELECT MAX(timestamp) FROM messages m WHERE m.session_id = l.session_id AND m.chat_id = l.chat_id AND m.source IS NULL) AS last_at,
                (SELECT content FROM messages m WHERE m.session_id = l.session_id AND m.chat_id = l.chat_id AND m.source IS NULL ORDER BY timestamp DESC, id DESC LIMIT 1) AS last_message,
                (SELECT COUNT(*) FROM tasks t WHERE t.session_id = l.session_id AND t.chat_id = l.chat_id AND t.status = 'pending' AND t.due_date <= ?) AS overdue,
                (SELECT COUNT(*) FROM ai_gaps g WHERE g.session_id = l.session_id AND g.chat_id = l.chat_id AND g.status = 'open') AS gaps
         FROM leads l WHERE l.session_id = ? AND l.chat_id != 'simulado@multbot' AND l.last_update >= ?`,
        [now, sessionId, now - 30 * DAY]
    );
    return rows
        .filter((r) => r.needs || !r.chat_id.endsWith('@g.us'))
        .filter((r) => r.last_at && (r.needs || !r.radar_dismissed_at || r.last_at > r.radar_dismissed_at))
        .map((r) => {
            const age = now - r.last_at;
            const reasons = [];
            const add = (type, score, text) => reasons.push({ type, score, text });
            const waitingSince = r.needs ? r.needs_human_since || r.last_at : null;
            if (r.needs) add('waiting', 100, r.draft ? 'Resposta esperando a sua aprovação' : r.needs_human_since || r.bot_paused ? 'Esperando você responder' : 'Ainda sem resposta');
            if (r.sentiment === 'angry' && age < 7 * DAY) add('angry', 80, 'Contato insatisfeito');
            if (r.gaps) add('gap', 70, 'O Muse prometeu confirmar uma informação');
            if (r.overdue) add('task', 60, r.overdue > 1 ? `${r.overdue} lembretes vencidos` : 'Lembrete vencido');
            if (r.stage_open && r.last_message_from === 'bot' && ['hot', 'warm'].includes(r.temperature) && age > DAY) {
                add('cooling', r.temperature === 'hot' ? 50 : 30, r.temperature === 'hot' ? 'Interesse alto, parado há mais de um dia' : 'Conversa parada há mais de um dia');
            }
            return { ...r, waitingSince, reasons: reasons.sort((a, b) => b.score - a.score) };
        })
        .filter((r) => r.reasons.length)
        .sort((a, b) => b.reasons[0].score - a.reasons[0].score || (a.waitingSince || a.last_at) - (b.waitingSince || b.last_at));
}

const dismiss = (sessionId, chatId) =>
    db.run('UPDATE leads SET radar_dismissed_at = ?, needs_human_since = NULL WHERE session_id = ? AND chat_id = ?', [Date.now(), sessionId, chatId]);

/** Avisa uma vez por espera quando alguém fica sem resposta numa conversa em que o Muse não está. */
async function alertWaiting(sessionManager, now = Date.now()) {
    for (const [sessionId, { config }] of sessionManager.sessions) {
        if (!isOpen(config.hours, new Date(now))) continue;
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
                `${lead.name || lead.chat_id.split('@')[0]} espera resposta há ${Math.round((now - lead.since) / MIN)} minutos.`,
                lead.chat_id
            );
        }
    }
}

module.exports = { needs, list, dismiss, alertWaiting };
