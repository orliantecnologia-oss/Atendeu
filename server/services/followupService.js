const crypto = require('crypto');
const db = require('../db/database');
const pacing = require('./pacingService');

class FollowupService {
    // --- SEQUENCES ---
    async getSequences(sessionId) {
        try {
            const sequences = await db.all(
                'SELECT * FROM followup_sequences WHERE session_id = ? ORDER BY created_at DESC',
                [sessionId]
            );
            // Fetch steps for each sequence to show summary
            for (const seq of sequences) {
                const steps = await db.all(
                    'SELECT * FROM followup_steps WHERE sequence_id = ? ORDER BY step_order ASC',
                    [seq.id]
                );
                seq.stepsCount = steps.length;
            }
            return sequences;
        } catch (e) {
            console.error('[Followup] Erro ao buscar sequências:', e);
            return [];
        }
    }

    /** Sequências que a IA pode iniciar por conta própria. */
    getManualSequences(sessionId) {
        return db.all("SELECT id, name FROM followup_sequences WHERE session_id = ? AND is_active = 1 AND lower(trigger_type) = 'manual'", [sessionId]);
    }

    async createSequence(sessionId, name, triggerType = 'manual') {
        const id = `seq_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;
        const now = Date.now();
        await db.run(
            'INSERT INTO followup_sequences (id, session_id, name, trigger_type, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?)',
            [id, sessionId, name, triggerType, 1, now]
        );
        return { id, sessionId, name, triggerType, isActive: 1, createdAt: now, stepsCount: 0 };
    }

    async deleteSequence(sessionId, seqId) {
        await db.run('DELETE FROM followup_sequences WHERE id = ? AND session_id = ?', [seqId, sessionId]);
        await db.run('DELETE FROM followup_steps WHERE sequence_id = ?', [seqId]);
        // Cancel pending jobs
        await db.run("UPDATE followup_jobs SET status = 'cancelled' WHERE sequence_id = ? AND status = 'pending'", [
            seqId
        ]);
        return true;
    }

    async updateSequence(sessionId, seqId, updates) {
        const sets = [];
        const values = [];
        if (updates.name) {
            sets.push('name = ?');
            values.push(updates.name);
        }
        if (updates.trigger_type) {
            sets.push('trigger_type = ?');
            values.push(updates.trigger_type);
        }
        if (updates.trigger_value !== undefined) {
            sets.push('trigger_value = ?');
            values.push(updates.trigger_value);
        }

        if (updates.is_active !== undefined) {
            sets.push('is_active = ?');
            values.push(updates.is_active ? 1 : 0);
        }

        if (sets.length === 0) return;

        values.push(sessionId, seqId);
        await db.run(`UPDATE followup_sequences SET ${sets.join(', ')} WHERE session_id = ? AND id = ?`, values);
        return { id: seqId, ...updates };
    }

    async toggleSequence(sessionId, seqId, isActive) {
        await db.run('UPDATE followup_sequences SET is_active = ? WHERE id = ? AND session_id = ?', [
            isActive ? 1 : 0,
            seqId,
            sessionId
        ]);
        return true;
    }

    // --- AUTOMATION TRIGGERS ---
    async checkAndEnroll(sessionId, triggerType, triggerValue, leadId, chatId) {
        try {
            console.log(`[Followup] Verificando gatilhos: ${triggerType} = ${triggerValue} para ${chatId}`);

            if (triggerType === 'KEYWORD') {
                const userMsg = triggerValue.toLowerCase();
                const sequences = await db.all(
                    'SELECT * FROM followup_sequences WHERE session_id = ? AND is_active = 1 AND trigger_type = \'KEYWORD\'',
                    [sessionId]
                );

                for (const seq of sequences) {
                    if (!seq.trigger_value) continue;
                    
                    // Suporte a múltiplas palavras-chave separadas por vírgula
                    const keywords = seq.trigger_value.split(',').map(k => k.trim().toLowerCase()).filter(Boolean);
                    const matched = keywords.some(k => userMsg.includes(k));

                    if (matched) {
                        console.log(`[Followup] Palavra-chave matcheou para sequência: ${seq.name}`);
                        // Verifica se já existe um job pendente para esta sequência e lead
                        const existing = await db.get(
                            "SELECT id FROM followup_jobs WHERE sequence_id = ? AND lead_id = ? AND status = 'pending'",
                            [seq.id, leadId]
                        );

                        if (!existing) {
                            await this.enrollLead(sessionId, leadId, chatId, seq.id);
                        } else {
                            console.log(`[Followup] Lead já tem um job pendente para a sequência ${seq.name}.`);
                        }
                    }
                }
                return;
            }

            let query = 'SELECT * FROM followup_sequences WHERE session_id = ? AND is_active = 1 AND trigger_type = ?';
            const params = [sessionId, triggerType];

            // Filter by value if applicable (e.g. specific tag or column)
            if (triggerValue) {
                query += " AND (trigger_value = ? OR trigger_value IS NULL OR trigger_value = '')";
                params.push(triggerValue);
            } else {
                // For global triggers like NEW_LEAD without specific value requirement
                query += " AND (trigger_value IS NULL OR trigger_value = '')";
            }

            const sequences = await db.all(query, params);

            if (sequences.length === 0) return;

            console.log(`[Followup] Encontradas ${sequences.length} sequências para o gatilho.`);

            for (const seq of sequences) {
                // Check if already enrolled (prevent duplicates)
                const existing = await db.get(
                    "SELECT id FROM followup_jobs WHERE sequence_id = ? AND lead_id = ? AND (status = 'pending' OR status = 'completed')",
                    [seq.id, leadId]
                );

                if (!existing) {
                    await this.enrollLead(sessionId, leadId, chatId, seq.id);
                } else {
                    console.log(`[Followup] Lead já inscrito/completado na sequência ${seq.name}. Ignorando.`);
                }
            }
        } catch (e) {
            console.error('[Followup] Erro no checkAndEnroll:', e);
        }
    }

    // --- STEPS ---
    async getSteps(seqId) {
        return await db.all('SELECT * FROM followup_steps WHERE sequence_id = ? ORDER BY step_order ASC', [seqId]);
    }

    async updateSteps(seqId, steps) {
        // Full replace strategy for simplicity
        await db.run('DELETE FROM followup_steps WHERE sequence_id = ?', [seqId]);
 
        for (let i = 0; i < steps.length; i++) {
            const step = steps[i];
            const id = `step_${crypto.randomUUID()}`;
            await db.run(
                'INSERT INTO followup_steps (id, sequence_id, step_order, delay_seconds, delay_min, delay_max, is_random_delay, message_content, message_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                [
                    id, 
                    seqId, 
                    i, 
                    step.delay_seconds || 60, 
                    step.delay_min || null, 
                    step.delay_max || null, 
                    step.is_random_delay || 0,
                    step.message_content, 
                    step.message_type || 'text'
                ]
            );
        }
        return await this.getSteps(seqId);
    }

    // --- JOBS & ENGINE ---
    async enrollLead(sessionId, leadId, chatId, seqId, initialRunAt = null) {
        // Check if sequence exists and has steps
        const sequence = await db.get('SELECT * FROM followup_sequences WHERE id = ? AND session_id = ?', [seqId, sessionId]);
        if (!sequence) throw new Error('Sequência não encontrada');
        if (!sequence.is_active) throw new Error('Sequência inativa');

        const steps = await this.getSteps(seqId);
        if (steps.length === 0) throw new Error('Sequência sem passos configurados');

        const firstStep = steps[0];

        const now = Date.now();
        // If initialRunAt is provided, use it (for Recovery immediate run). Otherwise calculate standard delay.
        const nextRunAt = initialRunAt || (now + firstStep.delay_seconds * 1000);

        const jobId = `job_${crypto.randomUUID()}`;

        await db.run(
            'INSERT INTO followup_jobs (id, lead_id, sequence_id, session_id, chat_id, current_step_order, next_run_at, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [jobId, leadId, seqId, sessionId, chatId, 0, nextRunAt, 'pending', now]
        );

        console.log(`[Followup] Lead ${chatId} inscrito na sequência ${sequence.name}.`);
        return jobId;
    }

    // This method should be called periodically (e.g., every 30s)
    async processJobs(chatService, sessionManager) {
        // Um lote pode passar de 30s; sem a trava, o ciclo seguinte reenviava as mesmas mensagens.
        if (this.processing) return;
        this.processing = true;
        try {
            const now = Date.now();
            // Find pending jobs that fit the time
            const jobs = await db.all(
                "SELECT * FROM followup_jobs WHERE status = 'pending' AND next_run_at <= ? LIMIT 20",
                [now]
            );

            if (jobs.length > 0) {
                console.log(`[Followup] Processando ${jobs.length} jobs...`);
            }

            for (const job of jobs) {
                await this.executeJob(job, chatService, sessionManager);
            }

            // --- RECOVERY MODE SCHEDULER ---
            // Run inactive check (only if there are no pending jobs for potential leads)
            await this.processRecovery(chatService);
        } catch (e) {
            console.error('[Followup] Erro no processamento de jobs:', e);
        } finally {
            this.processing = false;
        }
    }

    // --- RECOVERY LOGIC ---
    async cancelRecovery(sessionId, chatId) {
        // Cancel all pending jobs for this chat in recovery sequences
        await db.run(
            `UPDATE followup_jobs 
             SET status = 'cancelled' 
             WHERE session_id = ? AND chat_id = ? AND status = 'pending' 
             AND sequence_id IN (SELECT id FROM followup_sequences WHERE trigger_type = 'INACTIVITY')`,
            [sessionId, chatId]
        );
    }

    async processRecovery(chatService) {
        // This is complex. We need to find leads that:
        // 1. Last msg was from BOT
        // 2. Are NOT 'closed'
        // 3. Have passed the inactivity threshold of the recovery sequence
        // 4. Are NOT already enrolled in a recovery sequence

        const sequences = await db.all(
            "SELECT * FROM followup_sequences WHERE trigger_type = 'INACTIVITY' AND is_active = 1"
        );

        for (const seq of sequences) {
            // Get first step delay to calculate threshold
            const steps = await this.getSteps(seq.id);
            if (steps.length === 0) continue;

            const firstStep = steps[0];
            const thresholdMs = firstStep.delay_seconds * 1000;
            const cutoffTime = Date.now() - thresholdMs;

            // Find candidates
            const candidates = await db.all(
                `SELECT * FROM leads 
                 WHERE session_id = ? 
                 AND last_message_from = 'bot' 
                 AND status NOT LIKE 'closed%'
                 AND COALESCE(opted_out, 0) = 0
                 AND COALESCE(bot_paused, 0) = 0
                 AND last_update <= ? 
                 AND NOT EXISTS (
                    -- Uma recuperação por silêncio: só recomeça depois que o cliente voltar a falar.
                    SELECT 1 FROM followup_jobs j
                    WHERE j.lead_id = leads.id AND j.sequence_id = ?
                    AND j.created_at >= COALESCE((
                        SELECT MAX(m.timestamp) FROM messages m
                        WHERE m.session_id = leads.session_id AND m.chat_id = leads.chat_id AND m.role = 'user'), 0)
                 )`,
                [seq.session_id, cutoffTime, seq.id]
            );

            if (candidates.length > 0) {
                console.log(
                    `[Followup] Encontrados ${candidates.length} candidatos para recuperação (Seq: ${seq.name})`
                );
                for (const lead of candidates) {
                    // Pass Date.now() to run IMMEDIATELY because they are already late (past threshold)
                    await this.enrollLead(lead.session_id, lead.id, lead.chat_id, seq.id, Date.now());
                }
            }
        }
    }

    async executeJob(job, chatService, sessionManager) {
        try {
            const connection = sessionManager.getSession(job.session_id)?.connection;
            if (!connection?.isConnected) {
                // WhatsApp fora do ar: adia em vez de descartar a sequência.
                await db.run('UPDATE followup_jobs SET next_run_at = ? WHERE id = ?', [Date.now() + 60000, job.id]);
                return;
            }
            const fresh = await db.get('SELECT status FROM followup_jobs WHERE id = ?', [job.id]);
            if (fresh?.status !== 'pending') return; // cancelado enquanto esperava na fila

            const steps = await this.getSteps(job.sequence_id);
            const currentStep = steps.find((s) => s.step_order === job.current_step_order);

            if (!currentStep) {
                // Step sequence mismatch (maybe step failed), mark complete
                await db.run("UPDATE followup_jobs SET status = 'completed' WHERE id = ?", [job.id]);
                return;
            }

            const live = await pacing.isLive(job.session_id, job.chat_id);
            if (!live) {
                const gate = await pacing.check(job.session_id, sessionManager.getSession(job.session_id).config);
                if (!gate.ok) {
                    await db.run('UPDATE followup_jobs SET next_run_at = ? WHERE id = ?', [gate.until + Math.floor(Math.random() * 300000), job.id]);
                    return;
                }
            }

            // 1. Send Message
            console.log(
                `[Followup] Enviando mensagem para ${job.chat_id} (Seq: ${job.sequence_id}, Step: ${job.current_step_order})`
            );
 
            // Simulação de Presença (Humanização)
            const session = sessionManager.getSession(job.session_id);
            if (session && session.connection) {
                const sock = session.connection.getSocket();
                if (sock) {
                    const presenceType = currentStep.message_type === 'audio' ? 'recording' : 'composing';
                    await sock.sendPresenceUpdate(presenceType, job.chat_id);
                    // Pequeno delay para a pessoa ver o status por 2~5 segundos
                    await new Promise(r => setTimeout(r, 2000 + Math.random() * 3000));
                }
            }
 
            // Basic variable replacement
            let content = currentStep.message_content || '';
            const lead = await db.get('SELECT name FROM leads WHERE chat_id = ? AND session_id = ?', [
                job.chat_id,
                job.session_id
            ]);
            const leadName = lead ? lead.name || 'Cliente' : 'Cliente';
            content = content.replace(/{name}/g, leadName).replace(/{nome}/g, leadName);
 
            // Enviar via ChatService (suporta mídias)
            const msgOptions = {
                ptt: currentStep.message_type === 'audio',
                caption: currentStep.message_type !== 'text' ? content : undefined
            };
            
            await chatService.sendMessage(
                job.session_id, 
                job.chat_id, 
                currentStep.message_type === 'text' ? content : content || currentStep.message_content, 
                currentStep.message_type || 'text', 
                msgOptions, 
                sessionManager
            );
 
            if (session && session.connection) {
                const sock = session.connection.getSocket();
                if (sock) await sock.sendPresenceUpdate('paused', job.chat_id);
            }
 
            if (!live) await pacing.record(job.session_id);

            // 2. Schedule Next Step
            const nextStepOrder = job.current_step_order + 1;
            const nextStep = steps.find((s) => s.step_order === nextStepOrder);
 
            if (nextStep) {
                const now = Date.now();
                let delay = nextStep.delay_seconds * 1000;
                
                // Lógica de Delay Randômico
                if (nextStep.is_random_delay && nextStep.delay_min && nextStep.delay_max) {
                    const min = nextStep.delay_min * 1000;
                    const max = nextStep.delay_max * 1000;
                    delay = Math.floor(Math.random() * (max - min + 1) + min);
                    console.log(`[Followup] Delay randômico aplicado: ${delay / 1000}s`);
                }
 
                const nextRunAt = now + delay;
                await db.run(
                    "UPDATE followup_jobs SET current_step_order = ?, next_run_at = ?, status = 'pending' WHERE id = ?",
                    [nextStepOrder, nextRunAt, job.id]
                );
                console.log(`[Followup] Próximo passo agendado para ${job.chat_id}`);
            } else {
                // No more steps, complete
                await db.run("UPDATE followup_jobs SET status = 'completed', next_run_at = NULL WHERE id = ?", [
                    job.id
                ]);
                console.log(`[Followup] Sequência finalizada para ${job.chat_id}`);
            }
        } catch (e) {
            console.error(`[Followup] Falha no job ${job.id}:`, e);
            // Optionally mark as failed or retry? For now, failed.
            await db.run("UPDATE followup_jobs SET status = 'failed' WHERE id = ?", [job.id]);
        }
    }
}

module.exports = new FollowupService();
