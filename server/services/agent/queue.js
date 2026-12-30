/**
 * Conversas esperando o agente (o Muse) escrever.
 * Uma linha por conversa: ela espera enquanto a última mensagem do contato (message_id) for mais nova que a última
 * já resolvida (handled_id), ou enquanto houver um pedido do dono (task). Assim nada se perde se a máquina dormir ou o processo cair no meio.
 */
const db = require('../../db/database');

const MIN = 60000;
const LEASE_MS = 4 * MIN; // tempo para o agente ler e escrever antes de a conversa voltar para a fila
const WAKE_AFTER = [MIN, 5 * MIN, 10 * MIN, 20 * MIN, 40 * MIN]; // espera antes de cada novo aviso; depois, desiste

const find = (sessionId, chatId) => db.get('SELECT * FROM agent_queue WHERE session_id = ? AND chat_id = ?', [sessionId, chatId]);
const byId = (id) => db.get('SELECT * FROM agent_queue WHERE id = ?', [id]);
const isOpen = (turn) => turn.message_id > turn.handled_id || !!turn.task;

/** Mensagens do contato que ainda não tiveram resposta. */
async function unanswered(sessionId, chatId) {
    const current = await find(sessionId, chatId);
    const after = current
        ? current.handled_id
        : (await db.get("SELECT MAX(id) AS id FROM messages WHERE session_id = ? AND chat_id = ? AND role = 'assistant' AND source IS NULL", [sessionId, chatId])).id || 0;
    return db.all(
        "SELECT id, content, timestamp, media, transcript FROM messages WHERE session_id = ? AND chat_id = ? AND role = 'user' AND id > ? ORDER BY timestamp, id",
        [sessionId, chatId, after]
    );
}

const lastId = (messages) => Math.max(...messages.map((m) => m.id));

/** Põe a conversa na fila. Uma mensagem nova derruba o rascunho e volta a avisar, mas não tira a conversa de quem está escrevendo. */
async function open(sessionId, chatId) {
    const waiting = await unanswered(sessionId, chatId);
    if (!waiting.length) return;
    await db.run(
        `INSERT INTO agent_queue (session_id, chat_id, message_id, since) VALUES (?, ?, ?, ?)
         ON CONFLICT (session_id, chat_id) DO UPDATE SET
            message_id = excluded.message_id, since = excluded.since, wakes = 0, rejected = 0, draft = NULL, files = NULL
         WHERE message_id < excluded.message_id`,
        [sessionId, chatId, lastId(waiting), waiting[0].timestamp]
    );
}

/** O dono quer que o Muse escreva nesta conversa. direct: sai sem passar pelo dono, porque ele já deixou combinado. */
async function openTask(sessionId, chatId, task, { direct = false } = {}) {
    const last = (await db.get("SELECT MAX(id) AS id FROM messages WHERE session_id = ? AND chat_id = ? AND role = 'user'", [sessionId, chatId])).id || 0;
    await db.run(
        `INSERT INTO agent_queue (session_id, chat_id, message_id, handled_id, since, task, task_direct) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (session_id, chat_id) DO UPDATE SET
            task = excluded.task, task_direct = excluded.task_direct, since = CASE WHEN message_id > handled_id THEN since ELSE excluded.since END,
            claimed_at = NULL, woken_at = NULL, wakes = 0, rejected = 0, draft = NULL, files = NULL`,
        [sessionId, chatId, last, last, Date.now(), task, direct ? 1 : 0]
    );
}

/** Resolvida até a mensagem upTo: respondida, dispensada ou assumida por uma pessoa. O que chegou depois continua esperando. */
async function close(sessionId, chatId, upTo) {
    upTo ??= (await db.get("SELECT MAX(id) AS id FROM messages WHERE session_id = ? AND chat_id = ? AND role = 'user'", [sessionId, chatId])).id || 0;
    await db.run(
        `UPDATE agent_queue SET handled_id = MAX(handled_id, ?), claimed_at = NULL, woken_at = NULL, wakes = 0, rejected = 0, draft = NULL, files = NULL,
            task = NULL, task_direct = 0
         WHERE session_id = ? AND chat_id = ? AND (message_id > handled_id OR task IS NOT NULL OR draft IS NOT NULL)`,
        [upTo, sessionId, chatId]
    );
}

/** As que esperam, da mais antiga para a mais nova. */
const pending = () =>
    db.all(
        `SELECT q.*, l.name, l.bot_paused FROM agent_queue q
         LEFT JOIN leads l ON l.session_id = q.session_id AND l.chat_id = q.chat_id
         WHERE q.message_id > q.handled_id OR q.task IS NOT NULL ORDER BY q.since, q.id`
    );

const isClaimed = (turn, now = Date.now()) => !!turn.claimed_at && now - turn.claimed_at < LEASE_MS;

/** Reserva a conversa para um agente só: dois avisos seguidos podem acordar dois ao mesmo tempo. */
async function claim(id, now = Date.now()) {
    const { changes } = await db.run('UPDATE agent_queue SET claimed_at = ? WHERE id = ? AND (claimed_at IS NULL OR claimed_at <= ?)', [
        now, id, now - LEASE_MS
    ]);
    return changes > 0;
}

const release = (id) => db.run('UPDATE agent_queue SET claimed_at = NULL WHERE id = ?', [id]);
const saveDraft = (id, text, files = []) =>
    db.run('UPDATE agent_queue SET draft = ?, files = ?, claimed_at = NULL WHERE id = ?', [text, files.length ? JSON.stringify(files) : null, id]);
const reject = (id) => db.run('UPDATE agent_queue SET rejected = rejected + 1 WHERE id = ?', [id]);

/** Conversas que ainda valem um aviso. Os intervalos crescem para um agente parado não gastar tokens à toa. */
const dueForWake = (turns, now = Date.now()) =>
    turns.filter((t) => t.draft === null && !isClaimed(t, now) && t.wakes < WAKE_AFTER.length && (!t.woken_at || now - t.woken_at >= WAKE_AFTER[t.wakes]));

/** Todos os avisos já foram dados e o último também venceu. */
const exhausted = (turn, now = Date.now()) => turn.wakes >= WAKE_AFTER.length && now - (turn.woken_at || 0) >= WAKE_AFTER.at(-1);

async function markWoken(turns, now = Date.now()) {
    for (const turn of turns) await db.run('UPDATE agent_queue SET wakes = wakes + 1, woken_at = ? WHERE id = ?', [now, turn.id]);
}

module.exports = {
    open, openTask, close, pending, find, byId, isOpen, unanswered, lastId, claim, isClaimed, release, saveDraft, reject, dueForWake, exhausted, markWoken, LEASE_MS
};
