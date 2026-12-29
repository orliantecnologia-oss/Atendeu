const db = require('../db/database');
const { localDate } = require('../utils/dates');
const { canSend, dailyCap } = require('../utils/schedule');

const LIVE_MS = 60 * 60000;

/** Se o cliente falou há pouco, o envio é continuação da conversa, não uma abordagem. */
async function isLive(sessionId, chatId) {
    const row = await db.get("SELECT MAX(timestamp) AS at FROM messages WHERE session_id = ? AND chat_id = ? AND role = 'user'", [sessionId, chatId]);
    return !!row?.at && Date.now() - row.at < LIVE_MS;
}

async function sentToday(sessionId) {
    const row = await db.get('SELECT count FROM proactive_sends WHERE session_id = ? AND day = ?', [sessionId, localDate()]);
    return row?.count || 0;
}

const check = async (sessionId, config) => canSend(config?.pacing, await sentToday(sessionId));

const record = (sessionId) =>
    db.run('INSERT INTO proactive_sends (session_id, day, count) VALUES (?, ?, 1) ON CONFLICT(session_id, day) DO UPDATE SET count = count + 1', [
        sessionId,
        localDate()
    ]);

async function status(sessionId, config) {
    const cap = dailyCap(config?.pacing, Date.now());
    const gate = await check(sessionId, config);
    return { sentToday: await sentToday(sessionId), cap: Number.isFinite(cap) ? cap : null, ...gate };
}

module.exports = { isLive, check, record, status };
