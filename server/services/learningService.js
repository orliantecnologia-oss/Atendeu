const { randomUUID } = require('crypto');
const db = require('../db/database');
const knowledgeBase = require('./knowledgeBase');
const notificationService = require('./notificationService');
const { similarity } = require('../utils/text');

/** O que aconteceu nas respostas do Muse, para os relatórios. */
const log = (sessionId, chatId, type) =>
    db.run('INSERT INTO ai_events (session_id, chat_id, type, created_at) VALUES (?, ?, ?, ?)', [sessionId, chatId, type, Date.now()]);

/** Guarda uma pergunta que o Muse não soube responder. Perguntas parecidas somam no mesmo registro. */
async function recordGap(sessionId, chatId, rawQuestion) {
    const question = String(rawQuestion || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (question.length < 6) return;
    await log(sessionId, chatId, 'unknown');
    const open = await db.all("SELECT * FROM ai_gaps WHERE session_id = ? AND status = 'open'", [sessionId]);
    const match = open.find((g) => similarity(g.question, question) >= 0.75);
    const now = Date.now();
    if (match) {
        await db.run('UPDATE ai_gaps SET hits = hits + 1, chat_id = ?, updated_at = ? WHERE id = ?', [chatId, now, match.id]);
        return;
    }
    await db.run("INSERT INTO ai_gaps (id, session_id, chat_id, question, status, hits, created_at, updated_at) VALUES (?, ?, ?, ?, 'open', 1, ?, ?)", [
        randomUUID(), sessionId, chatId, question, now, now
    ]);
    await notificationService.create(sessionId, 'learning', `O Muse não soube responder: "${question.slice(0, 120)}"`, chatId);
}

const list = (sessionId) =>
    db.all(
        `SELECT g.*, l.name AS customer FROM ai_gaps g LEFT JOIN leads l ON l.session_id = g.session_id AND l.chat_id = g.chat_id
         WHERE g.session_id = ? AND g.status IN ('open', 'answered') ORDER BY g.status = 'answered', g.hits DESC, g.updated_at DESC LIMIT 200`,
        [sessionId]
    );

async function publishTaught(sessionId) {
    const rows = await db.all("SELECT question, answer FROM ai_gaps WHERE session_id = ? AND status = 'answered' ORDER BY updated_at", [sessionId]);
    knowledgeBase.setTaught(sessionId, rows);
}

/** Só o que uma pessoa escreveu entra na base: o Muse nunca ensina a si mesmo. */
async function answer(sessionId, id, { question, answer: text }) {
    const clean = String(text || '').trim().slice(0, 3000);
    if (!clean) throw Object.assign(new Error('Escreva a resposta.'), { status: 400 });
    const asked = String(question || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    const now = Date.now();
    if (id) {
        await db.run("UPDATE ai_gaps SET answer = ?, question = COALESCE(NULLIF(?, ''), question), status = 'answered', updated_at = ? WHERE id = ? AND session_id = ?", [
            clean, asked, now, id, sessionId
        ]);
    } else {
        if (!asked) throw Object.assign(new Error('Escreva a pergunta.'), { status: 400 });
        id = randomUUID();
        await db.run("INSERT INTO ai_gaps (id, session_id, question, answer, status, hits, created_at, updated_at) VALUES (?, ?, ?, ?, 'answered', 0, ?, ?)", [
            id, sessionId, asked, clean, now, now
        ]);
    }
    await publishTaught(sessionId);
    return db.get('SELECT * FROM ai_gaps WHERE id = ?', [id]);
}

async function dismiss(sessionId, id) {
    await db.run("UPDATE ai_gaps SET status = 'ignored', updated_at = ? WHERE id = ? AND session_id = ?", [Date.now(), id, sessionId]);
    await publishTaught(sessionId);
}

/** Excluir o documento "Respostas ensinadas" na base também esvazia a lista que o gera. */
async function clearTaught(sessionId) {
    await db.run("UPDATE ai_gaps SET status = 'ignored' WHERE session_id = ? AND status = 'answered'", [sessionId]);
    await publishTaught(sessionId);
}

async function overview(sessionId, days = 30) {
    const since = Date.now() - days * 86400000;
    const count = async (sql, params) => (await db.get(sql, params)).n;
    const [events, conversations, handedOver, open, taught] = await Promise.all([
        db.all('SELECT type, COUNT(*) AS n FROM ai_events WHERE session_id = ? AND created_at >= ? GROUP BY type', [sessionId, since]),
        count("SELECT COUNT(DISTINCT chat_id) AS n FROM messages WHERE session_id = ? AND role = 'user' AND timestamp >= ?", [sessionId, since]),
        count("SELECT COUNT(DISTINCT chat_id) AS n FROM ai_events WHERE session_id = ? AND type = 'handoff' AND created_at >= ?", [sessionId, since]),
        count("SELECT COUNT(*) AS n FROM ai_gaps WHERE session_id = ? AND status = 'open'", [sessionId]),
        count("SELECT COUNT(*) AS n FROM ai_gaps WHERE session_id = ? AND status = 'answered'", [sessionId])
    ]);
    return {
        conversations,
        handedOver,
        autonomy: conversations ? Math.max(0, Math.round((1 - handedOver / conversations) * 100)) : null,
        openGaps: open,
        taught,
        events: Object.fromEntries(events.map((e) => [e.type, e.n]))
    };
}

module.exports = { log, recordGap, list, answer, dismiss, clearTaught, overview };
