/** Mensagens com hora marcada: um texto pronto do dono, ou um pedido para o Muse escrever na hora. */
const { randomUUID } = require('crypto');
const db = require('../db/database');
const agentQueue = require('./agent/queue');
const notificationService = require('./notificationService');
const { fill } = require('../utils/fill');

const DAY = 86400000;
const MAX_AHEAD = 180 * DAY;
const MAX_LATE = 12 * 3600000; // a máquina ficou parada por mais que isso: melhor o dono decidir
const invalid = (message) => Object.assign(new Error(message), { status: 400 });

const pending = (sessionId, chatId) =>
    db.all("SELECT id, kind, content, run_at FROM scheduled_messages WHERE session_id = ? AND chat_id = ? AND status = 'pendente' ORDER BY run_at", [sessionId, chatId]);

async function create(sessionId, chatId, { kind, content, runAt }) {
    const text = String(content || '').trim().slice(0, 3500);
    const at = Number(runAt);
    if (!text) throw invalid('Escreva a mensagem.');
    if (!(at > Date.now())) throw invalid('Escolha um horário que ainda não passou.');
    if (at > Date.now() + MAX_AHEAD) throw invalid('Agende para os próximos seis meses.');
    const id = randomUUID();
    await db.run("INSERT INTO scheduled_messages (id, session_id, chat_id, kind, content, run_at, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pendente', ?)", [
        id, sessionId, chatId, kind === 'pedido' ? 'pedido' : 'texto', text, at, Date.now()
    ]);
    return id;
}

const cancel = (sessionId, id) => db.run("UPDATE scheduled_messages SET status = 'cancelada' WHERE id = ? AND session_id = ? AND status = 'pendente'", [id, sessionId]);

async function sendDue(chatService, manager, now = Date.now()) {
    const rows = await db.all("SELECT * FROM scheduled_messages WHERE status = 'pendente' AND run_at <= ? ORDER BY run_at LIMIT 10", [now]);
    for (const row of rows) {
        const session = manager.getSession(row.session_id);
        const lead = session && (await db.get('SELECT name, opted_out FROM leads WHERE session_id = ? AND chat_id = ?', [row.session_id, row.chat_id]));
        const finish = (status, error = null) => db.run('UPDATE scheduled_messages SET status = ?, error = ?, sent_at = ? WHERE id = ?', [status, error, now, row.id]);
        if (!lead) {
            await finish('cancelada', 'O contato não existe mais.');
            continue;
        }
        const who = lead.name || row.chat_id.split('@')[0];
        if (lead.opted_out) {
            await finish('cancelada', 'O contato pediu para não receber mensagens.');
            continue;
        }
        if (now - row.run_at > MAX_LATE) {
            await finish('falhou', 'O WhatsApp estava fora do ar na hora marcada.');
            await notificationService.create(row.session_id, 'system', `A mensagem agendada para ${who} não saiu: o WhatsApp estava fora do ar na hora marcada.`, row.chat_id);
            continue;
        }
        if (!session.connection.isConnected) continue; // tenta de novo no próximo ciclo
        try {
            if (row.kind === 'pedido') await agentQueue.openTask(row.session_id, row.chat_id, row.content, { direct: true });
            else {
                await finish('enviada'); // antes de enviar, para uma queda no meio não repetir a mensagem
                await chatService.sendText(row.session_id, row.chat_id, fill(row.content, { name: lead.name, phone: row.chat_id.split('@')[0] }), 'dono', manager);
            }
            await finish('enviada');
        } catch (err) {
            await finish('falhou', err.message.slice(0, 300));
            await notificationService.create(row.session_id, 'system', `A mensagem agendada para ${who} não saiu: ${err.message}`, row.chat_id);
        }
    }
}

module.exports = { pending, create, cancel, sendDue };
