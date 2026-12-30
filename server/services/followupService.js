/** Sequências: mensagens que saem sozinhas, com intervalo, depois de um gatilho. */
const { randomUUID } = require('crypto');
const db = require('../db/database');
const pacing = require('./pacingService');
const agentQueue = require('./agent/queue');
const { fill } = require('../utils/fill');

const TRIGGERS = ['manual', 'NEW_LEAD', 'KEYWORD', 'COLUMN_MOVE', 'INACTIVITY'];
const MAX_STEPS = 20;
const MIN_DELAY = 60; // segundos
const MAX_DELAY = 90 * 86400;

const invalid = (message) => Object.assign(new Error(message), { status: 400 });
const steps = (sequenceId) => db.all('SELECT * FROM followup_steps WHERE sequence_id = ? ORDER BY step_order', [sequenceId]);

/** delay_min e delay_max: um intervalo sorteado, para as mensagens não saírem sempre na mesma hora. */
function delayOf(step) {
    if (step.is_random_delay && step.delay_min && step.delay_max > step.delay_min) {
        return Math.round((step.delay_min + Math.random() * (step.delay_max - step.delay_min)) * 1000);
    }
    return Math.max(step.delay_seconds || 0, MIN_DELAY) * 1000;
}

class FollowupService {
    // --- CADASTRO ---

    async getSequences(sessionId) {
        const rows = await db.all(
            `SELECT s.*, (SELECT COUNT(*) FROM followup_jobs j WHERE j.sequence_id = s.id AND j.status = 'pending') AS running,
                (SELECT COUNT(*) FROM followup_jobs j WHERE j.sequence_id = s.id) AS total
             FROM followup_sequences s WHERE s.session_id = ? ORDER BY s.created_at DESC`,
            [sessionId]
        );
        for (const row of rows) row.steps = await steps(row.id);
        return rows;
    }

    /** Sequências que o Muse pode iniciar por conta própria. */
    getManualSequences(sessionId) {
        return db.all("SELECT id, name FROM followup_sequences WHERE session_id = ? AND is_active = 1 AND lower(trigger_type) = 'manual'", [sessionId]);
    }

    /** Cria ou troca a sequência inteira. Nasce desligada, para o dono conferir antes. */
    async saveSequence(sessionId, id, input) {
        const name = String(input?.name || '').trim().slice(0, 80);
        if (!name) throw invalid('Dê um nome para a sequência.');
        const trigger = TRIGGERS.includes(input.trigger_type) ? input.trigger_type : 'manual';
        const value = String(input.trigger_value || '').trim().slice(0, 300);
        if (trigger === 'KEYWORD' && !value) throw invalid('Escreva ao menos uma palavra que inicia a sequência.');
        const list = Array.isArray(input.steps) ? input.steps : [];
        if (!list.length || list.length > MAX_STEPS) throw invalid(`Use de 1 a ${MAX_STEPS} mensagens.`);
        const clean = list.map((s, i) => {
            const text = String(s?.message_content || '').trim().slice(0, 3500);
            if (!text) throw invalid(`A mensagem ${i + 1} está vazia.`);
            return { text, type: s.message_type === 'pedido' ? 'pedido' : 'text', delay: Math.min(Math.max(Math.round(Number(s.delay_seconds)) || MIN_DELAY, MIN_DELAY), MAX_DELAY) };
        });
        if (id) {
            const { changes } = await db.run('UPDATE followup_sequences SET name = ?, trigger_type = ?, trigger_value = ? WHERE id = ? AND session_id = ?', [name, trigger, value, id, sessionId]);
            if (!changes) throw Object.assign(new Error('Sequência não encontrada.'), { status: 404 });
        } else {
            id = `seq_${randomUUID()}`;
            await db.run('INSERT INTO followup_sequences (id, session_id, name, trigger_type, trigger_value, is_active, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)', [
                id, sessionId, name, trigger, value, Date.now()
            ]);
        }
        await db.run('DELETE FROM followup_steps WHERE sequence_id = ?', [id]);
        for (const [order, step] of clean.entries()) {
            await db.run('INSERT INTO followup_steps (id, sequence_id, step_order, delay_seconds, message_content, message_type) VALUES (?, ?, ?, ?, ?, ?)', [
                `step_${randomUUID()}`, id, order, step.delay, step.text, step.type
            ]);
        }
        return id;
    }

    async toggleSequence(sessionId, id, active) {
        await db.run('UPDATE followup_sequences SET is_active = ? WHERE id = ? AND session_id = ?', [active ? 1 : 0, id, sessionId]);
        if (!active) await db.run("UPDATE followup_jobs SET status = 'cancelled' WHERE sequence_id = ? AND session_id = ? AND status = 'pending'", [id, sessionId]);
    }

    async deleteSequence(sessionId, id) {
        const { changes } = await db.run('DELETE FROM followup_sequences WHERE id = ? AND session_id = ?', [id, sessionId]);
        if (!changes) return;
        await db.run('DELETE FROM followup_steps WHERE sequence_id = ?', [id]);
        await db.run("UPDATE followup_jobs SET status = 'cancelled' WHERE sequence_id = ? AND status = 'pending'", [id]);
    }

    // --- GATILHOS ---

    async checkAndEnroll(sessionId, trigger, value, leadId, chatId) {
        try {
            const sequences = await db.all('SELECT * FROM followup_sequences WHERE session_id = ? AND is_active = 1 AND trigger_type = ?', [sessionId, trigger]);
            for (const seq of sequences) {
                const wanted = seq.trigger_value || '';
                if (trigger === 'KEYWORD') {
                    const text = String(value || '').toLowerCase();
                    const words = wanted.split(',').map((w) => w.trim().toLowerCase()).filter(Boolean);
                    if (!words.some((w) => text.includes(w))) continue;
                } else if (wanted && wanted !== value) continue;
                // Palavra-chave pode recomeçar depois de terminar; os outros gatilhos valem uma vez por contato.
                const repeat = trigger === 'KEYWORD' ? "status = 'pending'" : "status IN ('pending', 'completed')";
                if (await db.get(`SELECT 1 FROM followup_jobs WHERE sequence_id = ? AND lead_id = ? AND ${repeat}`, [seq.id, leadId])) continue;
                await this.enrollLead(sessionId, leadId, chatId, seq.id).catch((err) => console.error('[Sequência]', err.message));
            }
        } catch (err) {
            console.error('[Sequência] Gatilho:', err.message);
        }
    }

    async enrollLead(sessionId, leadId, chatId, sequenceId, runAt = null) {
        const sequence = await db.get('SELECT * FROM followup_sequences WHERE id = ? AND session_id = ?', [sequenceId, sessionId]);
        if (!sequence) throw Object.assign(new Error('Sequência não encontrada.'), { status: 404 });
        if (!sequence.is_active) throw invalid('Ligue a sequência antes de usá-la.');
        const [first] = await steps(sequenceId);
        if (!first) throw invalid('Esta sequência não tem mensagens.');
        const id = `job_${randomUUID()}`;
        await db.run(
            "INSERT INTO followup_jobs (id, lead_id, sequence_id, session_id, chat_id, current_step_order, next_run_at, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)",
            [id, leadId, sequenceId, sessionId, chatId, first.step_order, runAt || Date.now() + delayOf(first), Date.now()]
        );
        return id;
    }

    /** Tira um contato de uma sequência em andamento. */
    unenroll(sessionId, chatId, sequenceId) {
        return db.run("UPDATE followup_jobs SET status = 'cancelled' WHERE session_id = ? AND chat_id = ? AND sequence_id = ? AND status = 'pending'", [sessionId, chatId, sequenceId]);
    }

    /** A pessoa voltou a falar: não faz sentido continuar perguntando se ela ainda está por aí. */
    cancelRecovery(sessionId, chatId) {
        return db.run(
            `UPDATE followup_jobs SET status = 'cancelled' WHERE session_id = ? AND chat_id = ? AND status = 'pending'
             AND sequence_id IN (SELECT id FROM followup_sequences WHERE trigger_type = 'INACTIVITY')`,
            [sessionId, chatId]
        );
    }

    // --- ENVIO ---

    async processJobs(chatService, sessionManager) {
        // Um lote pode passar do ciclo; sem a trava, o seguinte reenviaria as mesmas mensagens.
        if (this.processing) return;
        this.processing = true;
        try {
            const due = await db.all("SELECT * FROM followup_jobs WHERE status = 'pending' AND next_run_at <= ? ORDER BY next_run_at LIMIT 20", [Date.now()]);
            for (const job of due) await this.executeJob(job, chatService, sessionManager);
            await this.processRecovery();
        } catch (err) {
            console.error('[Sequência]', err.message);
        } finally {
            this.processing = false;
        }
    }

    /** Quem parou de responder: o Muse falou por último e o silêncio passou do primeiro intervalo. */
    async processRecovery(now = Date.now()) {
        for (const seq of await db.all("SELECT * FROM followup_sequences WHERE trigger_type = 'INACTIVITY' AND is_active = 1")) {
            const [first] = await steps(seq.id);
            if (!first) continue;
            const quiet = await db.all(
                `SELECT * FROM leads WHERE session_id = ? AND last_message_from = 'bot' AND last_update <= ?
                 AND COALESCE(opted_out, 0) = 0 AND COALESCE(bot_paused, 0) = 0
                 AND status NOT IN (SELECT id FROM kanban_columns WHERE session_id = leads.session_id AND kind IN ('ganho', 'perdido'))
                 AND status != 'archived'
                 AND NOT EXISTS (
                    -- Uma recuperação por silêncio: só recomeça depois que a pessoa voltar a falar.
                    SELECT 1 FROM followup_jobs j WHERE j.lead_id = leads.id AND j.sequence_id = ? AND j.created_at >= COALESCE((
                        SELECT MAX(m.timestamp) FROM messages m
                        WHERE m.session_id = leads.session_id AND m.chat_id = leads.chat_id AND m.role = 'user'), 0))
                 LIMIT 100`,
                [seq.session_id, now - Math.max(first.delay_seconds, MIN_DELAY) * 1000, seq.id]
            );
            for (const lead of quiet) await this.enrollLead(lead.session_id, lead.id, lead.chat_id, seq.id, now);
        }
    }

    async executeJob(job, chatService, sessionManager) {
        const update = (fields) =>
            db.run(`UPDATE followup_jobs SET ${Object.keys(fields).map((k) => `${k} = ?`).join(', ')} WHERE id = ? AND status = 'pending'`, [...Object.values(fields), job.id]);
        try {
            const session = sessionManager.getSession(job.session_id);
            // WhatsApp fora do ar: adia em vez de descartar a sequência.
            if (!session?.connection.isConnected) return void (await update({ next_run_at: Date.now() + 60000 }));
            const fresh = await db.get('SELECT status FROM followup_jobs WHERE id = ?', [job.id]);
            if (fresh?.status !== 'pending') return; // cancelado enquanto esperava na fila

            const all = await steps(job.sequence_id);
            const step = all.find((s) => s.step_order === job.current_step_order);
            const lead = await db.get('SELECT * FROM leads WHERE session_id = ? AND chat_id = ?', [job.session_id, job.chat_id]);
            if (!step || !lead || lead.opted_out) return void (await update({ status: step && lead ? 'cancelled' : 'completed' }));

            const live = await pacing.isLive(job.session_id, job.chat_id);
            if (!live) {
                const gate = await pacing.check(job.session_id, session.config);
                if (!gate.ok) return void (await update({ next_run_at: gate.until + Math.floor(Math.random() * 300000) }));
            }
            const text = fill(step.message_content, { name: lead.name, phone: job.chat_id.split('@')[0] });
            if (step.message_type === 'pedido') await agentQueue.openTask(job.session_id, job.chat_id, text, { direct: true });
            else await chatService.sendText(job.session_id, job.chat_id, text, 'sistema', sessionManager);
            if (!live) await pacing.record(job.session_id);

            const next = all.find((s) => s.step_order > job.current_step_order);
            await update(next ? { current_step_order: next.step_order, next_run_at: Date.now() + delayOf(next) } : { status: 'completed' });
        } catch (err) {
            console.error('[Sequência] Envio:', err.message);
            await update(err.status === 503 ? { next_run_at: Date.now() + 60000 } : { status: 'failed' });
        }
    }
}

module.exports = new FollowupService();
module.exports.TRIGGERS = TRIGGERS;
