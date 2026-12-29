const db = require('../db/database');
const chatHistory = require('./storage/chatHistory');
const openRouterService = require('./ai/openrouter');
const followupService = require('./followupService');

class CrmService {
    constructor() {
        this.io = null;
    }

    setIo(io) {
        this.io = io;
    }

    // --- COLUMNS MANAGEMENT ---
    async getColumns(sessionId) {
        try {
            const columns = await db.all(
                'SELECT * FROM kanban_columns WHERE session_id = ? ORDER BY display_order ASC',
                [sessionId]
            );

            if (columns.length === 0) {
                // Initialize Defaults
                const defaults = [
                    { id: `new_${sessionId}`, title: 'Novos Contatos', color: '#3B82F6', display_order: 0 },
                    { id: `interested_${sessionId}`, title: 'Interessados', color: '#EAB308', display_order: 1 },
                    { id: `negotiation_${sessionId}`, title: 'Em Negociação', color: '#F97316', display_order: 2 },
                    { id: `closed_${sessionId}`, title: 'Fechado/Pago', color: '#22C55E', display_order: 3 }
                ];

                for (const col of defaults) {
                    await db.run(
                        'INSERT INTO kanban_columns (id, session_id, title, color, display_order) VALUES (?, ?, ?, ?, ?)',
                        [col.id, sessionId, col.title, col.color, col.display_order]
                    );
                }
                return defaults;
            }
            return columns;
        } catch (e) {
            console.error('Erro ao buscar colunas:', e);
            return [];
        }
    }

    async addColumn(sessionId, title, color) {
        const id = `col_${require('crypto').randomUUID()}`;
        // Get max order
        const last = await db.get('SELECT MAX(display_order) as maxOrder FROM kanban_columns WHERE session_id = ?', [
            sessionId
        ]);
        const order = (last?.maxOrder || 0) + 1;

        await db.run(
            'INSERT INTO kanban_columns (id, session_id, title, color, display_order) VALUES (?, ?, ?, ?, ?)',
            [id, sessionId, title, color, order]
        );
        return { id, sessionId, title, color, display_order: order };
    }

    async updateColumn(sessionId, colId, updates) {
        // Build dynamic query
        const sets = [];
        const values = [];
        if (updates.title) {
            sets.push('title = ?');
            values.push(updates.title);
        }
        if (updates.color) {
            sets.push('color = ?');
            values.push(updates.color);
        }

        if (sets.length === 0) return null;

        values.push(colId);
        values.push(sessionId);

        await db.run(`UPDATE kanban_columns SET ${sets.join(', ')} WHERE id = ? AND session_id = ?`, values);
        return { id: colId, ...updates }; // optimistically return
    }

    async deleteColumn(sessionId, colId) {
        await db.run('DELETE FROM kanban_columns WHERE id = ? AND session_id = ?', [colId, sessionId]);
        return true;
    }

    // --- LEADS MANAGEMENT ---
    async getLeads(sessionId) {
        try {
            const rows = await db.all('SELECT * FROM leads WHERE session_id = ?', [sessionId]);
            return rows.map(this.mapLeadRow);
        } catch (e) {
            console.error('Erro ao buscar leads:', e);
            return [];
        }
    }

    async getLead(sessionId, chatId) {
        try {
            const row = await db.get('SELECT * FROM leads WHERE session_id = ? AND chat_id = ?', [sessionId, chatId]);
            return row ? this.mapLeadRow(row) : null;
        } catch (e) {
            return null;
        }
    }

    mapLeadRow(row) {
        return {
            ...row,
            chatId: row.chat_id,
            sessionId: row.session_id,
            tags: JSON.parse(row.tags || '[]'),
            lastUpdate: row.last_update,
            createdAt: row.created_at,
            profilePicUrl: row.profile_pic_url,
            sentiment: row.sentiment || 'neutral'
        };
    }

    async updateLeadStatus(sessionId, chatId, status) {
        await db.run('UPDATE leads SET status = ?, last_update = ? WHERE session_id = ? AND chat_id = ?', [
            status,
            Date.now(),
            sessionId,
            chatId
        ]);
        const updatedLead = await this.getLead(sessionId, chatId);

        // Trigger: COLUMN_MOVE
        if (updatedLead) {
            followupService.checkAndEnroll(sessionId, 'COLUMN_MOVE', status, updatedLead.id, chatId);
            if (this.io) {
                this.io.emit('leadUpdated', { sessionId, lead: updatedLead });
            }
        }

        return updatedLead;
    }

    async addTag(sessionId, chatId, tagName) {
        const lead = await this.getLead(sessionId, chatId);
        if (!lead) return null;

        const tags = new Set(lead.tags || []);
        tags.add(tagName);
        const tagsArr = Array.from(tags);

        await db.run('UPDATE leads SET tags = ?, last_update = ? WHERE id = ?', [
            JSON.stringify(tagsArr),
            Date.now(),
            lead.id
        ]);

        const updated = await this.getLead(sessionId, chatId);
        if (this.io) this.io.emit('leadUpdated', { sessionId, lead: updated });
        return updated;
    }

    async removeTag(sessionId, chatId, tagName) {
        const lead = await this.getLead(sessionId, chatId);
        if (!lead) return null;

        const tags = (lead.tags || []).filter(t => t !== tagName);

        await db.run('UPDATE leads SET tags = ?, last_update = ? WHERE id = ?', [
            JSON.stringify(tags),
            Date.now(),
            lead.id
        ]);

        const updated = await this.getLead(sessionId, chatId);
        if (this.io) this.io.emit('leadUpdated', { sessionId, lead: updated });
        return updated;
    }

    async updateLead(sessionId, chatId, updates) {
        const lead = await this.getLead(sessionId, chatId);
        if (!lead) return null;

        const sets = ['last_update = ?'];
        const values = [Date.now()];

        if (updates.name) { sets.push('name = ?'); values.push(updates.name); }
        if (updates.email) { sets.push('email = ?'); values.push(updates.email); }
        if (updates.temperature) { sets.push('temperature = ?'); values.push(updates.temperature); }
        if (updates.summary) { sets.push('summary = ?'); values.push(updates.summary); }
        if (updates.status) { sets.push('status = ?'); values.push(updates.status); }
        if (updates.sentiment) { sets.push('sentiment = ?'); values.push(updates.sentiment); }

        values.push(lead.id);

        await db.run(`UPDATE leads SET ${sets.join(', ')} WHERE id = ?`, values);

        const updated = await this.getLead(sessionId, chatId);
        if (this.io) this.io.emit('leadUpdated', { sessionId, lead: updated });
        return updated;
    }

    /** Cria o contato na primeira mensagem ou atualiza a última atividade. */
    async trackInteraction(sessionId, chatId, name, profilePicUrl) {
        const now = Date.now();
        const leadId = `${sessionId}_${chatId}`;
        // OR IGNORE: duas mensagens simultâneas do mesmo contato novo não podem falhar.
        const { changes } = await db.run(
            `INSERT OR IGNORE INTO leads (
                id, session_id, chat_id, name, status, temperature, tags,
                profile_pic_url, summary, email, last_update, created_at, last_message_from
            ) VALUES (?, ?, ?, ?, ?, 'cold', '[]', ?, 'Novo contato detectado.', '', ?, ?, 'user')`,
            [leadId, sessionId, chatId, name || chatId, `new_${sessionId}`, profilePicUrl || null, now, now]
        );
        if (!changes) {
            // O nome do WhatsApp só substitui um telefone; nomes corrigidos no CRM são preservados.
            const phone = chatId.split('@')[0];
            await db.run(
                `UPDATE leads SET last_update = ?, profile_pic_url = COALESCE(?, profile_pic_url),
                    name = CASE WHEN name IS NULL OR name IN (?, ?) THEN ? ELSE name END
                 WHERE session_id = ? AND chat_id = ?`,
                [now, profilePicUrl || null, phone, chatId, name || phone, sessionId, chatId]
            );
        }
        const lead = await this.getLead(sessionId, chatId);
        if (changes) await followupService.checkAndEnroll(sessionId, 'NEW_LEAD', null, lead.id, chatId);
        if (this.io) this.io.emit('leadUpdated', { sessionId, lead });
        return lead;
    }

    async setBotPaused(sessionId, chatId, paused) {
        await db.run('UPDATE leads SET bot_paused = ? WHERE session_id = ? AND chat_id = ?', [paused ? 1 : 0, sessionId, chatId]);
    }

    async setOptOut(sessionId, chatId, optedOut) {
        await db.run('UPDATE leads SET opted_out = ? WHERE session_id = ? AND chat_id = ?', [optedOut ? 1 : 0, sessionId, chatId]);
        if (optedOut) {
            await db.run("UPDATE followup_jobs SET status = 'cancelled' WHERE session_id = ? AND chat_id = ? AND status = 'pending'", [sessionId, chatId]);
        }
    }

    async addManualLead(sessionId, name, phone, email = '', tags = [], addToKanban = true) {
        const chatId = phone.includes('@') ? phone : `${phone.replace(/\D/g, '')}@s.whatsapp.net`;

        const existing = await this.getLead(sessionId, chatId);
        if (existing) throw new Error('Cliente já cadastrado');

        const now = Date.now();
        const lead = {
            id: `${sessionId}_${chatId}`,
            sessionId,
            chatId,
            name,
            profilePicUrl: null,
            status: addToKanban ? `new_${sessionId}` : 'archived',
            temperature: 'cold',
            summary: 'Cliente cadastrado manualmente.',
            tags: tags || [],
            email,
            lastUpdate: now,
            createdAt: now
        };

        await db.run(
            `INSERT INTO leads (
                id, session_id, chat_id, name, status, temperature, tags, 
                profile_pic_url, summary, email, last_update, created_at, sentiment
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                lead.id,
                sessionId,
                chatId,
                lead.name,
                lead.status,
                lead.temperature,
                JSON.stringify(lead.tags),
                lead.profilePicUrl,
                lead.summary,
                lead.email,
                lead.lastUpdate,
                lead.createdAt,
                lead.sentiment
            ]
        );
        if (this.io) {
            this.io.emit('leadUpdated', { sessionId, lead });
        }
        return lead;
    }

    async getAllTags(sessionId) {
        const rows = await db.all('SELECT tags FROM leads WHERE session_id = ?', [sessionId]);
        const tags = new Set();
        rows.forEach((r) => {
            const list = JSON.parse(r.tags || '[]');
            list.forEach((t) => tags.add(t));
        });
        return Array.from(tags);
    }

    async getLeadsByTag(sessionId, tag) {
        // SQLite doesn't have good JSON support in basic version, used LIKE hack
        // or filter in JS. Since leads count is small (<1000 usually), JS filter is fine.
        const leads = await this.getLeads(sessionId);
        return leads.filter((l) => l.tags && l.tags.includes(tag));
    }

    async autoQualify(sessionId, chatId, apiKey, model) {
        const history = await chatHistory.getHistory(sessionId, chatId, 12);
        if (history.length < 2) return null;
        const columns = await this.getColumns(sessionId);

        try {
            const result = await openRouterService.generateJson(
                `Analise a conversa entre um vendedor e um cliente e classifique o cliente no funil.

CONVERSA:
${history.map((m) => `${m.role === 'user' ? 'Cliente' : 'Vendedor'}: ${m.content}`).join('\n')}

COLUNAS:
${columns.map((c) => `- ${c.id} (${c.title})`).join('\n')}

Responda: {"column_id":"id da coluna","temperature":"cold|warm|hot","summary":"resumo em 1 frase","name":"nome informado pelo cliente ou null","email":"e-mail informado ou null"}`,
                apiKey,
                { model, maxTokens: 300 }
            );
            if (!columns.some((c) => c.id === result.column_id)) return null;

            const current = await this.getLead(sessionId, chatId);
            if (!current) return null;
            await this.updateLead(sessionId, chatId, {
                temperature: ['cold', 'warm', 'hot'].includes(result.temperature) ? result.temperature : undefined,
                summary: typeof result.summary === 'string' ? result.summary : undefined,
                name: typeof result.name === 'string' ? result.name : undefined,
                email: /^\S+@\S+\.\S+$/.test(result.email || '') ? result.email : undefined
            });
            // Passa por updateLeadStatus para disparar os funis ligados à mudança de coluna.
            if (current.status !== result.column_id) await this.updateLeadStatus(sessionId, chatId, result.column_id);
            return await this.getLead(sessionId, chatId);
        } catch (error) {
            console.error('[CRM] Erro na auto-qualificação:', error.message);
            return null;
        }
    }
}

module.exports = new CrmService();
