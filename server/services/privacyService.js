const db = require('../db/database');
const campaignService = require('./campaignService');
const mediaStore = require('./mediaStore');
const suppression = require('./suppression');

/** Tudo que o sistema guarda sobre um contato, para atender a um pedido de acesso (LGPD, art. 18). */
async function exportContact(sessionId, chatId) {
    const where = 'WHERE session_id = ? AND chat_id = ?';
    const params = [sessionId, chatId];
    const [lead, messages, notes, orders, appointments, tasks, scheduled, ratings, campaigns, stages, prospect] = await Promise.all([
        db.get(`SELECT name, email, temperature, sentiment, tags, summary, value, created_at, last_update, opted_out FROM leads ${where}`, params),
        db.all(`SELECT role, content, transcript, timestamp FROM messages ${where} ORDER BY timestamp`, params),
        db.all(`SELECT author, content, created_at FROM contact_notes ${where} ORDER BY created_at`, params),
        db.all(`SELECT id, status, total, delivery_address, payment_method, created_at FROM catalog_orders ${where}`, params),
        db.all(`SELECT service_name, start_time, status, customer_name, customer_phone, customer_cpf, address, notes FROM scheduling_appointments ${where}`, params),
        db.all(`SELECT title, due_date, status FROM tasks ${where}`, params),
        db.all(`SELECT content, run_at, status FROM scheduled_messages ${where}`, params),
        db.all(`SELECT score, answered_at FROM ratings ${where} AND score IS NOT NULL`, params),
        campaignService.received(sessionId, chatId),
        db.all(`SELECT to_stage, created_at FROM stage_events ${where}`, params),
        db.get('SELECT name, segment, city, source, note, created_at FROM prospects WHERE session_id = ? AND phone_key = ?', [sessionId, campaignService.canonical(chatId.split('@')[0])])
    ]);
    if (!lead) return null;
    return { geradoEm: new Date().toISOString(), contato: { telefone: chatId.split('@')[0], ...lead }, conversas: messages, anotacoes: notes, pedidos: orders, agendamentos: appointments, lembretes: tasks, mensagensAgendadas: scheduled, notas: ratings, disparos: campaigns, etapas: stages, prospeccao: prospect || null };
}

/**
 * Apaga o contato e a conversa. Pedidos, agendamentos e vendas do funil ficam sem identificação, para não furar os relatórios.
 * O número entra, em forma de código, numa lista de bloqueio; senão o próximo disparo voltaria a procurá-lo.
 */
async function eraseContact(sessionId, chatId) {
    const lead = await db.get('SELECT name FROM leads WHERE session_id = ? AND chat_id = ?', [sessionId, chatId]);
    if (!lead) return false;
    const params = [sessionId, chatId];
    await suppression.add(sessionId, chatId);
    await db.run(
        `UPDATE catalog_orders SET chat_id = 'removido', lead_name = 'Contato removido', delivery_address = NULL, notes = NULL WHERE session_id = ? AND chat_id = ?`,
        params
    );
    await db.run(
        `UPDATE scheduling_appointments SET chat_id = 'removido', customer_name = 'Contato removido', customer_phone = NULL, customer_cpf = NULL,
            address = NULL, notes = NULL WHERE session_id = ? AND chat_id = ?`,
        params
    );
    await db.run("UPDATE stage_events SET chat_id = 'removido' WHERE session_id = ? AND chat_id = ?", params);
    if (lead.name && lead.name.length > 2) {
        await db.run('DELETE FROM notifications WHERE session_id = ? AND instr(message, ?) > 0', [sessionId, lead.name]);
    }
    await campaignService.forgetContact(sessionId, chatId);
    await mediaStore.forget(sessionId, chatId);
    for (const table of ['messages', 'contact_notes', 'tasks', 'followup_jobs', 'automation_runs', 'ai_events', 'notifications', 'agent_queue', 'scheduled_messages', 'entry_hits', 'ratings']) {
        await db.run(`DELETE FROM ${table} WHERE session_id = ? AND chat_id = ?`, params);
    }
    await db.run("DELETE FROM ai_gaps WHERE session_id = ? AND chat_id = ? AND status != 'answered'", params);
    await db.run('UPDATE ai_gaps SET chat_id = NULL WHERE session_id = ? AND chat_id = ?', params);
    // Avisos já enfileirados para sistemas externos também citam o contato.
    await db.run('DELETE FROM webhook_queue WHERE instr(payload, ?) > 0 AND instr(payload, ?) > 0', [sessionId, chatId.split('@')[0]]);
    await db.run('DELETE FROM leads WHERE session_id = ? AND chat_id = ?', params);
    return true;
}

module.exports = { exportContact, eraseContact };
