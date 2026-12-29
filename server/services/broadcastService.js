const db = require('../db/database');
const pacing = require('./pacingService');
const suppression = require('./suppression');
const chatHistory = require('./storage/chatHistory');
const { assertSafeUrl } = require('../utils/netGuard');

// Utility sleep function
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

class BroadcastService {
    constructor() {
        this.activeCampaigns = new Map();

        // Scheduler de agendamentos a cada 30 segundos
        this.schedulerInterval = setInterval(() => {
            this.checkScheduledCampaigns();
        }, 30000);
        this.schedulerInterval.unref();
    }

    async startCampaign(sessionId, campaignId, audience, messageConfig, options) {
        const steps = Array.isArray(messageConfig) ? messageConfig : [messageConfig];
        if (!campaignId || !Array.isArray(audience) || !audience.length || !steps.some((s) => s && s.type !== 'delay')) {
            throw Object.assign(new Error('Informe ao menos um contato e uma mensagem.'), { status: 400 });
        }
        for (const step of steps) {
            // Um caminho local aqui faria o servidor enviar os próprios arquivos pelo WhatsApp.
            if (step.mediaUrl && !step.mediaUrl.startsWith('data:')) await assertSafeUrl(step.mediaUrl);
        }
        const existing = await db.get('SELECT id FROM broadcast_campaigns WHERE id = ?', [campaignId]);
        if (existing) throw new Error('Campanha já existe.');

        const scheduledAt = options.scheduledAt ? new Date(options.scheduledAt).getTime() : null;
        const isScheduled = scheduledAt && scheduledAt > (Date.now() + 5000);

        const campaign = {
            id: campaignId,
            sessionId,
            name: options.name || `Campanha ${new Date().toLocaleString()}`,
            audience: audience.map((contact) => ({ ...contact, status: 'pending', currentStep: 0 })),
            messageConfig,
            options: {
                minDelay: options.minDelay || 3000,
                maxDelay: options.maxDelay || 10000,
                batchSize: options.batchSize || 10,
                batchDelay: options.batchDelay || 60000,
                scheduledAt: scheduledAt
            },
            stats: {
                total: audience.length,
                sent: 0,
                failed: 0,
                pending: audience.length
            },
            status: isScheduled ? 'scheduled' : 'running',
            currentIndex: 0,
            batchCount: 0,
            createdAt: Date.now(),
            updatedAt: Date.now()
        };

        await db.run(
            `INSERT INTO broadcast_campaigns (
                id, session_id, name, audience, message_config, options, stats, status, current_index, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                campaign.id,
                campaign.sessionId,
                campaign.name,
                JSON.stringify(campaign.audience),
                JSON.stringify(campaign.messageConfig),
                JSON.stringify(campaign.options),
                JSON.stringify(campaign.stats),
                campaign.status,
                campaign.currentIndex,
                campaign.createdAt,
                campaign.updatedAt
            ]
        );

        this.activeCampaigns.set(campaignId, { ...campaign, timeoutId: null });
        return campaign;
    }

    // Substitui variáveis de personalização na mensagem
    processMessageContent(content, contact) {
        if (!content) return '';
        let processed = content;

        const variables = {
            '{nome}': contact.name || '',
            '{name}': contact.name || '',
            '{telefone}': contact.chatId ? contact.chatId.split('@')[0] : '',
            '{phone}': contact.chatId ? contact.chatId.split('@')[0] : '',
            '{numero}': contact.chatId ? contact.chatId.split('@')[0] : '',
            '{extra1}': contact.extra1 || '',
            '{extra2}': contact.extra2 || '',
            '{extra3}': contact.extra3 || '',
            '{extra4}': contact.extra4 || ''
        };

        for (const [key, value] of Object.entries(variables)) {
            const safeKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            if (!value) {
                const regexWithSpace = new RegExp(' ' + safeKey, 'gi');
                processed = processed.replace(regexWithSpace, '');
            }
            const regex = new RegExp(safeKey, 'gi');
            processed = processed.replace(regex, value);
        }

        return processed.trim();
    }

    // Converte base64 ou URL para objeto Baileys
    getMediaContent(url) {
        if (url && url.startsWith('data:')) {
            const base64Data = url.split(',')[1];
            return Buffer.from(base64Data, 'base64');
        }
        return { url };
    }

    // Executa um único passo da sequência (uma mensagem de texto, áudio ou imagem)
    async executeSingleMessage(sock, jid, step, contact) {
        const finalContent = this.processMessageContent(step.content, contact);

        if (step.type === 'text') {
            await sock.sendMessage(jid, { text: finalContent });
        } else if (step.type === 'image') {
            await sock.sendMessage(jid, {
                image: this.getMediaContent(step.mediaUrl),
                caption: finalContent || ''
            });
        } else if (step.type === 'audio') {
            await sock.sendMessage(jid, {
                audio: this.getMediaContent(step.mediaUrl),
                mimetype: 'audio/mp4',
                ptt: step.ptt !== false
            });
        } else if (step.type === 'video') {
            await sock.sendMessage(jid, {
                video: this.getMediaContent(step.mediaUrl),
                caption: finalContent || '',
                gifPlayback: false
            });
        }
    }

    // Executa a sequência completa para um contato (multi-passo com delay e presence)
    async executeSequence(sock, contact, messageConfig) {
        const jid = contact.chatId;

        // Suporte retroativo: messageConfig pode ser objeto antigo (tipo único) ou array de passos
        const steps = Array.isArray(messageConfig) ? messageConfig : [messageConfig];

        // Continuar de onde parou (tolerância a falhas)
        const startStep = contact.currentStep || 0;

        for (let i = startStep; i < steps.length; i++) {
            const step = steps[i];

            if (step.type === 'delay') {
                const delayMs = step.ms || 5000;

                // Antecipar o próximo passo para saber qual presence usar
                const nextStep = steps[i + 1];
                if (nextStep) {
                    if (nextStep.type === 'audio') {
                        try { await sock.sendPresenceUpdate('recording', jid); } catch (e) { /* ignora erros de presence */ }
                    } else if (nextStep.type === 'text') {
                        try { await sock.sendPresenceUpdate('composing', jid); } catch (e) { /* ignora erros de presence */ }
                    }
                }

                await sleep(delayMs);

                try { await sock.sendPresenceUpdate('paused', jid); } catch (e) { /* ignora */ }

            } else {
                // Indicar presence antes de enviar (para text e audio especialmente)
                if (step.type === 'text') {
                    try { await sock.sendPresenceUpdate('composing', jid); } catch (e) { /* ignora */ }
                    await sleep(Math.min(1500, (step.content || '').length * 40)); // micro-delay humanizado
                    try { await sock.sendPresenceUpdate('paused', jid); } catch (e) { /* ignora */ }
                } else if (step.type === 'audio') {
                    try { await sock.sendPresenceUpdate('recording', jid); } catch (e) { /* ignora */ }
                    await sleep(1200);
                    try { await sock.sendPresenceUpdate('paused', jid); } catch (e) { /* ignora */ }
                }

                await this.executeSingleMessage(sock, jid, step, contact);

                // Salva progresso do passo atual no contato
                contact.currentStep = i + 1;
            }
        }
    }

    /** Um passo por vez em cada campanha: pausar e retomar rápido duplicava os envios. */
    async step(campaignId, sessionManager) {
        const active = this.activeCampaigns.get(campaignId);
        if (active?.inFlight) return;
        if (active) {
            clearTimeout(active.timeoutId);
            active.inFlight = true;
        }
        try {
            await this.runStep(campaignId, sessionManager);
        } catch (err) {
            console.error(`[Broadcast] Erro na campanha ${campaignId}:`, err.message);
        } finally {
            if (active) active.inFlight = false;
        }
    }

    async runStep(campaignId, sessionManager) {
        let campaign = this.activeCampaigns.get(campaignId);

        if (!campaign) {
            const row = await db.get('SELECT * FROM broadcast_campaigns WHERE id = ?', [campaignId]);
            if (!row) return;
            campaign = this.hydrateCampaign(row);
            this.activeCampaigns.set(campaignId, campaign);
        }

        if (campaign.status !== 'running') return;

        if (campaign.currentIndex >= campaign.audience.length) {
            campaign.status = 'completed';
            await this.updateCampaignState(campaign);
            this.activeCampaigns.delete(campaignId);
            return;
        }

        const contact = campaign.audience[campaign.currentIndex];
        const session = sessionManager.getSession(campaign.sessionId);

        if (!session || !session.connection.isConnected) {
            console.error(`[Broadcast] Sessão ${campaign.sessionId} indisponível. Pausando ${campaignId}.`);
            campaign.status = 'paused';
            await this.updateCampaignState(campaign);
            return;
        }

        const sock = session.connection.sock;
        contact.chatId = contact.chatId || contact.chat_id;
        const lead = await db.get('SELECT opted_out FROM leads WHERE session_id = ? AND chat_id = ?', [campaign.sessionId, contact.chatId]);

        const skip = contact.status === 'skipped' || lead?.opted_out || (await suppression.has(campaign.sessionId, contact.chatId));
        if (!skip) {
            const gate = await pacing.check(campaign.sessionId, session.config);
            if (!gate.ok) {
                // Continua "em andamento" e volta sozinha quando a janela abrir.
                campaign.waiting = { until: gate.until, reason: gate.reason };
                campaign.timeoutId = setTimeout(() => this.step(campaignId, sessionManager), Math.max(1000, gate.until - Date.now()) + Math.random() * 300000);
                campaign.timeoutId.unref();
                return;
            }
        }
        campaign.waiting = null;

        try {
            if (skip) {
                contact.status = 'skipped';
                campaign.stats.skipped = (campaign.stats.skipped || 0) + 1;
            } else {
                // Envia a sequência completa (Texto -> Delay -> Áudio -> Delay -> Imagem)
                await this.executeSequence(sock, contact, campaign.messageConfig);
                contact.status = 'sent';
                contact.currentStep = 0; // Resetar para próxima vez se reutilizar contato
                campaign.stats.sent++;
                await pacing.record(campaign.sessionId);
                await this.remember(campaign, contact).catch((err) => console.error('[Broadcast] Histórico:', err.message));
            }
        } catch (e) {
            console.error(`[Broadcast] Falha envio ${contact.chatId}:`, e.message);
            contact.status = 'failed';
            contact.error = e.message;
            contact.currentStep = 0;
            campaign.stats.failed++;
        }

        campaign.currentIndex++;
        campaign.batchCount++;
        campaign.stats.pending--;
        campaign.updatedAt = Date.now();

        await this.updateCampaignState(campaign);

        if (campaign.currentIndex < campaign.audience.length) {
            const delay = Math.floor(
                Math.random() * (campaign.options.maxDelay - campaign.options.minDelay + 1) + campaign.options.minDelay
            );

            const scheduledNext = () => {
                if (campaign.batchCount > 0 && campaign.batchCount % campaign.options.batchSize === 0) {
                    console.log(`[Broadcast] Pausa de lote para campanha ${campaignId}`);
                    campaign.timeoutId = setTimeout(() => {
                        campaign.batchCount = 0;
                        this.step(campaignId, sessionManager);
                    }, campaign.options.batchDelay);
                } else {
                    campaign.timeoutId = setTimeout(() => {
                        this.step(campaignId, sessionManager);
                    }, delay);
                }
            };

            scheduledNext();
        } else {
            campaign.status = 'completed';
            await this.updateCampaignState(campaign);
            this.activeCampaigns.delete(campaignId);
        }
    }

    /** Deixa o texto no histórico: quando o cliente responder "quero", a IA sabe do que se trata. */
    async remember(campaign, contact) {
        const steps = Array.isArray(campaign.messageConfig) ? campaign.messageConfig : [campaign.messageConfig];
        const text = steps.map((s) => (s.type === 'delay' ? '' : this.processMessageContent(s.content, contact))).filter(Boolean).join('\n');
        if (text) await chatHistory.addCampaignMessage(campaign.sessionId, contact.chatId, `[Campanha] ${text}`);
    }

    /** Tira os dados de um contato de todas as campanhas da sessão. */
    async forgetContact(sessionId, chatId) {
        const scrub = (audience) => {
            let found = false;
            audience.forEach((c, i) => {
                if ((c.chatId || c.chat_id) !== chatId) return;
                found = true;
                audience[i] = { chatId: 'removido', name: '', status: c.status === 'pending' ? 'skipped' : c.status, currentStep: 0 };
            });
            return found;
        };
        for (const row of await db.all('SELECT id, audience FROM broadcast_campaigns WHERE session_id = ? AND instr(audience, ?) > 0', [sessionId, chatId])) {
            const active = this.activeCampaigns.get(row.id);
            const audience = active ? active.audience : JSON.parse(row.audience);
            if (scrub(audience)) await db.run('UPDATE broadcast_campaigns SET audience = ? WHERE id = ?', [JSON.stringify(audience), row.id]);
        }
    }

    async updateCampaignState(campaign) {
        await db.run(
            `UPDATE broadcast_campaigns SET 
                audience = ?, stats = ?, status = ?, current_index = ?, updated_at = ?
            WHERE id = ?`,
            [
                JSON.stringify(campaign.audience),
                JSON.stringify(campaign.stats),
                campaign.status,
                campaign.currentIndex,
                Date.now(),
                campaign.id
            ]
        );
    }

    hydrateCampaign(row) {
        return {
            id: row.id,
            sessionId: row.session_id,
            name: row.name,
            audience: JSON.parse(row.audience),
            messageConfig: JSON.parse(row.message_config),
            options: JSON.parse(row.options),
            stats: JSON.parse(row.stats),
            status: row.status,
            currentIndex: row.current_index,
            batchCount: 0,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            timeoutId: null
        };
    }

    async resumeAll(sessionManager) {
        this.sessionManager = sessionManager;

        const running = await db.all("SELECT * FROM broadcast_campaigns WHERE status = 'running'");
        console.log(`[Broadcast] Recuperando ${running.length} campanhas interrompidas...`);

        for (const row of running) {
            const campaign = this.hydrateCampaign(row);
            this.activeCampaigns.set(campaign.id, campaign);
            console.log(`[Broadcast] Retomando campanha ${campaign.id} no índice ${campaign.currentIndex}`);
            this.step(campaign.id, sessionManager);
        }
    }

    async checkScheduledCampaigns() {
        if (!this.sessionManager) return;

        const scheduled = await db.all("SELECT * FROM broadcast_campaigns WHERE status = 'scheduled'");

        for (const row of scheduled) {
            const options = JSON.parse(row.options);
            const scheduledTime = options.scheduledAt ? new Date(options.scheduledAt).getTime() : 0;

            if (scheduledTime <= Date.now()) {
                console.log(`[Broadcast] Iniciando campanha agendada: ${row.id}`);
                await db.run("UPDATE broadcast_campaigns SET status = 'running' WHERE id = ?", [row.id]);

                const campaign = this.hydrateCampaign(row);
                campaign.status = 'running';
                this.activeCampaigns.set(campaign.id, campaign);
                this.step(campaign.id, this.sessionManager);
            }
        }
    }

    async start(sessionId, campaignId, audience, messageConfig, options, sessionManager) {
        if (!this.sessionManager) this.sessionManager = sessionManager;

        await this.startCampaign(sessionId, campaignId, audience, messageConfig, options);

        const campaign = this.activeCampaigns.get(campaignId);
        if (campaign && campaign.status === 'running') {
            this.step(campaignId, sessionManager);
        }

        return this.getStatus(campaignId);
    }

    async list(sessionId) {
        const rows = await db.all(
            'SELECT * FROM broadcast_campaigns WHERE session_id = ? ORDER BY created_at DESC',
            [sessionId]
        );

        return rows.map(row => {
            const stats = JSON.parse(row.stats);
            const options = JSON.parse(row.options);
            const audience = JSON.parse(row.audience);
            return {
                id: row.id,
                status: row.status,
                name: row.name,
                stats,
                progress: Math.round((row.current_index / Math.max(audience.length, 1)) * 100),
                scheduledAt: options.scheduledAt,
                waiting: (row.status === 'running' && this.activeCampaigns.get(row.id)?.waiting) || null,
                audienceCount: audience.length,
                createdAt: row.created_at
            };
        });
    }

    async getStatus(campaignId) {
        if (this.activeCampaigns.has(campaignId)) {
            const c = this.activeCampaigns.get(campaignId);
            return {
                id: c.id,
                status: c.status,
                stats: c.stats,
                progress: Math.round((c.currentIndex / Math.max(c.audience.length, 1)) * 100),
                scheduledAt: c.options.scheduledAt,
                waiting: (c.status === 'running' && c.waiting) || null
            };
        }

        const row = await db.get('SELECT * FROM broadcast_campaigns WHERE id = ?', [campaignId]);
        if (row) {
            const stats = JSON.parse(row.stats);
            const options = JSON.parse(row.options);
            const audience = JSON.parse(row.audience);
            return {
                id: row.id,
                status: row.status,
                stats,
                progress: Math.round((row.current_index / Math.max(audience.length, 1)) * 100),
                scheduledAt: options.scheduledAt
            };
        }
        return null;
    }

    async control(campaignId, action, sessionManager) {
        let campaign = this.activeCampaigns.get(campaignId);

        if (!campaign) {
            const row = await db.get('SELECT * FROM broadcast_campaigns WHERE id = ?', [campaignId]);
            if (row) {
                campaign = this.hydrateCampaign(row);
                this.activeCampaigns.set(campaignId, campaign);
            } else {
                return null;
            }
        }

        if (action === 'pause') {
            campaign.status = 'paused';
            if (campaign.timeoutId) clearTimeout(campaign.timeoutId);
        } else if (action === 'stop') {
            campaign.status = 'stopped';
            if (campaign.timeoutId) clearTimeout(campaign.timeoutId);
            this.activeCampaigns.delete(campaignId);
        } else if (action === 'resume') {
            if (campaign.status === 'paused' || campaign.status === 'running') {
                campaign.status = 'running';
                this.step(campaignId, sessionManager);
            }
        }

        if (campaign) {
            await db.run('UPDATE broadcast_campaigns SET status = ? WHERE id = ?', [campaign.status, campaignId]);
            return this.getStatus(campaignId);
        }

        return null;
    }

    async removeCampaign(campaignId) {
        const campaign = this.activeCampaigns.get(campaignId);
        if (campaign) {
            campaign.status = 'stopped';
            clearTimeout(campaign.timeoutId);
            this.activeCampaigns.delete(campaignId);
        }
        await db.run('DELETE FROM broadcast_campaigns WHERE id = ?', [campaignId]);
        return { success: true };
    }

    async filterNumbers(sessionId, numbers, sessionManager, onProgress) {
        const session = sessionManager.getSession(sessionId);
        if (!session || !session.connection || !session.connection.isConnected) {
            throw new Error('Sessão não está conectada ao WhatsApp.');
        }

        const sock = session.connection.sock;
        const results = [];
        const total = numbers.length;

        // Processa em lotes de 10 para evitar sobrecarga
        const batchSize = 10;
        for (let i = 0; i < numbers.length; i += batchSize) {
            const batch = numbers.slice(i, i + batchSize);
            
            await Promise.all(batch.map(async (num) => {
                try {
                    const clean = String(num).replace(/\D/g, '');
                    const jid = `${clean}@s.whatsapp.net`;
                    
                    // onWhatsApp retorna um array com info se existir, ou vazio se não
                    const [exists] = await sock.onWhatsApp(jid);
                    
                    if (exists && exists.exists) {
                        results.push({
                            number: clean,
                            exists: true,
                            jid: exists.jid
                        });
                    }
                } catch (err) {
                    console.error(`Erro ao filtrar número ${num}:`, err);
                }
            }));

            if (onProgress) {
                onProgress({
                    current: Math.min(i + batchSize, total),
                    total,
                    validCount: results.length
                });
            }

            // Pequeno delay entre lotes para respirar
            await sleep(500);
        }

        return results;
    }
}

module.exports = new BroadcastService();
