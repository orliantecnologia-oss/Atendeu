/** Contatos, etiquetas e funil. */
const { randomUUID } = require('crypto');
const db = require('../db/database');
const agentQueue = require('./agent/queue');
const followupService = require('./followupService');
const suppression = require('./suppression');
const { publish } = require('./events');

const OUTSIDE = 'archived'; // está nos contatos, mas ainda não entrou no funil
const KINDS = ['aberta', 'ganho', 'perdido'];
const DEFAULT_STAGES = [
    ['new', 'Novo', 'aberta'],
    ['interested', 'Em conversa', 'aberta'],
    ['negotiation', 'Proposta enviada', 'aberta'],
    ['closed', 'Fechado', 'ganho'],
    ['lost', 'Perdido', 'perdido']
];
const EDITABLE = ['name', 'email', 'temperature', 'summary', 'sentiment', 'value'];

const fail = (status, message) => Object.assign(new Error(message), { status });

function mapLead(row) {
    return { ...row, chatId: row.chat_id, sessionId: row.session_id, tags: JSON.parse(row.tags || '[]'), sentiment: row.sentiment || 'neutral' };
}

class CrmService {
    constructor() {
        this.tagLocks = new Map();
    }

    // --- FUNIL ---

    async getColumns(sessionId) {
        const columns = await db.all('SELECT * FROM kanban_columns WHERE session_id = ? ORDER BY display_order, rowid', [sessionId]);
        if (!columns.length) {
            for (const [order, [key, title, kind]] of DEFAULT_STAGES.entries()) {
                await db.run('INSERT OR IGNORE INTO kanban_columns (id, session_id, title, kind, display_order) VALUES (?, ?, ?, ?, ?)', [
                    `${key}_${sessionId}`, sessionId, title, kind, order
                ]);
            }
            return this.getColumns(sessionId);
        }
        if (columns.every((c) => !c.kind)) {
            // Funis criados antes de existir "ganho" e "perdido": o nome da etapa diz qual é qual.
            for (const c of columns) {
                c.kind = /perdid|desist|cancel/i.test(c.title) ? 'perdido' : /^closed_/.test(c.id) || /fechad|ganh|pago|vendid|conclu/i.test(c.title) ? 'ganho' : 'aberta';
                await db.run('UPDATE kanban_columns SET kind = ? WHERE id = ?', [c.kind, c.id]);
            }
        }
        return columns.map((c) => ({ ...c, kind: KINDS.includes(c.kind) ? c.kind : 'aberta' }));
    }

    async firstColumn(sessionId) {
        const columns = await this.getColumns(sessionId);
        return (columns.find((c) => c.kind === 'aberta') || columns[0]).id;
    }

    /** Recebe o funil inteiro, na ordem. Quem estava numa etapa apagada volta para a primeira. */
    async saveColumns(sessionId, list) {
        const stages = (Array.isArray(list) ? list : []).map((s) => ({
            id: s?.id ? String(s.id) : null,
            title: String(s?.title || '').replace(/\s+/g, ' ').trim().slice(0, 40),
            kind: KINDS.includes(s?.kind) ? s.kind : 'aberta'
        }));
        if (stages.length < 2 || stages.length > 12) throw fail(400, 'O funil precisa ter de 2 a 12 etapas.');
        if (stages.some((s) => !s.title)) throw fail(400, 'Dê um nome para cada etapa.');
        if (!stages.some((s) => s.kind === 'aberta')) throw fail(400, 'Deixe ao menos uma etapa em andamento.');
        const current = await this.getColumns(sessionId);
        for (const [order, stage] of stages.entries()) {
            if (stage.id && current.some((c) => c.id === stage.id)) {
                await db.run('UPDATE kanban_columns SET title = ?, kind = ?, display_order = ? WHERE id = ? AND session_id = ?', [stage.title, stage.kind, order, stage.id, sessionId]);
            } else {
                stage.id = `col_${randomUUID()}`;
                await db.run('INSERT INTO kanban_columns (id, session_id, title, kind, display_order) VALUES (?, ?, ?, ?, ?)', [stage.id, sessionId, stage.title, stage.kind, order]);
            }
        }
        const removed = current.filter((c) => !stages.some((s) => s.id === c.id));
        for (const { id } of removed) {
            await db.run('UPDATE leads SET status = ? WHERE session_id = ? AND status = ?', [stages.find((s) => s.kind === 'aberta').id, sessionId, id]);
            await db.run('DELETE FROM kanban_columns WHERE id = ? AND session_id = ?', [id, sessionId]);
        }
        await this.repairStages(sessionId);
    }

    /** Contato apontando para uma etapa que não existe sumiria do funil. */
    async repairStages(sessionId) {
        const first = await this.firstColumn(sessionId);
        await db.run(
            `UPDATE leads SET status = ? WHERE session_id = ? AND COALESCE(status, '') != '${OUTSIDE}'
             AND COALESCE(status, '') NOT IN (SELECT id FROM kanban_columns WHERE session_id = ?)`,
            [first, sessionId, sessionId]
        );
    }

    async updateLeadStatus(sessionId, chatId, status) {
        const before = await this.getLead(sessionId, chatId);
        if (!before || before.status === status) return before;
        await db.run('UPDATE leads SET status = ? WHERE id = ?', [status, before.id]);
        if (status !== OUTSIDE) {
            await this.recordStage(sessionId, chatId, before.status, status, before.value);
            await followupService.checkAndEnroll(sessionId, 'COLUMN_MOVE', status, before.id, chatId);
            publish('stage_changed', sessionId, chatId);
        }
        return this.getLead(sessionId, chatId);
    }

    recordStage(sessionId, chatId, from, to, value = null) {
        return db.run('INSERT INTO stage_events (session_id, chat_id, from_stage, to_stage, value, created_at) VALUES (?, ?, ?, ?, ?, ?)', [
            sessionId, chatId, from === OUTSIDE ? null : from, to, value, Date.now()
        ]);
    }

    // --- CONTATOS ---

    async getLead(sessionId, chatId) {
        const row = await db.get('SELECT * FROM leads WHERE session_id = ? AND chat_id = ?', [sessionId, chatId]);
        return row ? mapLead(row) : null;
    }

    async updateLead(sessionId, chatId, updates) {
        const lead = await this.getLead(sessionId, chatId);
        if (!lead) return null;
        const fields = EDITABLE.filter((f) => updates[f] !== undefined);
        if (fields.length) await db.run(`UPDATE leads SET ${fields.map((f) => `${f} = ?`).join(', ')} WHERE id = ?`, [...fields.map((f) => updates[f]), lead.id]);
        return this.getLead(sessionId, chatId);
    }

    insertLead(sessionId, chatId, name, status, now) {
        // OR IGNORE: duas mensagens simultâneas do mesmo contato novo não podem falhar.
        return db.run(
            `INSERT OR IGNORE INTO leads (id, session_id, chat_id, name, status, temperature, tags, summary, email, last_update, created_at)
             VALUES (?, ?, ?, ?, ?, 'cold', '[]', '', '', ?, ?)`,
            [`${sessionId}_${chatId}`, sessionId, chatId, name || chatId.split('@')[0], status, now, now]
        );
    }

    /** Põe alguém nos contatos sem abrir conversa nem disparar automações: importação e disparos. */
    async ensureContact(sessionId, chatId, name) {
        const { changes } = await this.insertLead(sessionId, chatId, name, OUTSIDE, Date.now());
        if (changes && (await suppression.has(sessionId, chatId))) await this.setOptOut(sessionId, chatId, true);
        return { lead: await this.getLead(sessionId, chatId), isNew: changes > 0 };
    }

    /** Cria o contato na primeira mensagem ou atualiza a última atividade. */
    async trackInteraction(sessionId, chatId, name) {
        const now = Date.now();
        const phone = chatId.split('@')[0];
        const first = await this.firstColumn(sessionId);
        const { changes } = await this.insertLead(sessionId, chatId, name || phone, first, now);
        if (!changes) {
            // O nome do WhatsApp só substitui um telefone; nomes corrigidos no painel são preservados.
            await db.run(
                `UPDATE leads SET last_update = ?, name = CASE WHEN name IS NULL OR name IN ('', ?, ?) THEN ? ELSE name END WHERE session_id = ? AND chat_id = ?`,
                [now, phone, chatId, name || phone, sessionId, chatId]
            );
        }
        // Contato apagado que volta a escrever é atendido, mas segue fora dos disparos até pedir VOLTAR.
        if (changes && (await suppression.has(sessionId, chatId))) await this.setOptOut(sessionId, chatId, true);
        // Veio de uma lista e escreveu pela primeira vez: agora entra no funil.
        const joined = changes ? 1 : (await db.run('UPDATE leads SET status = ? WHERE session_id = ? AND chat_id = ? AND status = ?', [first, sessionId, chatId, OUTSIDE])).changes;
        const lead = await this.getLead(sessionId, chatId);
        if (joined) {
            await this.recordStage(sessionId, chatId, null, first, lead.value);
            await followupService.checkAndEnroll(sessionId, 'NEW_LEAD', null, lead.id, chatId);
            publish('new_lead', sessionId, chatId);
        }
        return lead;
    }

    // --- ETIQUETAS ---

    /** Uma alteração de etiquetas por vez em cada contato: duas simultâneas perdiam uma delas. */
    changeTags(sessionId, chatId, change) {
        const key = `${sessionId}:${chatId}`;
        const turn = (this.tagLocks.get(key) || Promise.resolve()).then(async () => {
            const lead = await this.getLead(sessionId, chatId);
            if (!lead) return null;
            const tags = change(lead.tags);
            if (tags.join('\n') !== lead.tags.join('\n')) await db.run('UPDATE leads SET tags = ? WHERE id = ?', [JSON.stringify(tags), lead.id]);
            return { ...lead, tags };
        });
        const settled = turn.catch(() => {});
        this.tagLocks.set(key, settled);
        settled.then(() => this.tagLocks.get(key) === settled && this.tagLocks.delete(key));
        return turn;
    }

    async addTag(sessionId, chatId, rawName) {
        const tag = String(rawName || '').replace(/\s+/g, ' ').trim().slice(0, 40);
        if (!tag) return null;
        let isNew = false;
        const lead = await this.changeTags(sessionId, chatId, (tags) => {
            isNew = !tags.some((t) => t.toLowerCase() === tag.toLowerCase());
            return isNew ? [...tags, tag] : tags;
        });
        if (lead && isNew) publish('tag_added', sessionId, chatId, { tag });
        return lead;
    }

    removeTag(sessionId, chatId, tag) {
        return this.changeTags(sessionId, chatId, (tags) => tags.filter((t) => t !== tag));
    }

    /** Troca o nome em todos os contatos. Sem nome novo, apaga a etiqueta. */
    async renameTag(sessionId, tag, next) {
        const rows = await db.all('SELECT chat_id FROM leads WHERE session_id = ? AND EXISTS (SELECT 1 FROM json_each(leads.tags) WHERE value = ?)', [sessionId, tag]);
        for (const { chat_id: chatId } of rows) {
            await this.changeTags(sessionId, chatId, (tags) => [...new Set(tags.map((t) => (t === tag ? next : t)).filter(Boolean))]);
        }
        return rows.length;
    }

    getAllTags(sessionId) {
        return db.all(
            `SELECT t.value AS name, COUNT(*) AS total FROM leads l, json_each(l.tags) t WHERE l.session_id = ? GROUP BY t.value ORDER BY total DESC, name`,
            [sessionId]
        );
    }

    // --- ATENDIMENTO ---

    /** waiting: o contato ficou esperando uma pessoa. Sem isso, a conversa sumiria da vista do dono. */
    async setBotPaused(sessionId, chatId, paused, { waiting = false, until = null } = {}) {
        await db.run(
            `UPDATE leads SET bot_paused = ?, needs_human_since = CASE WHEN ? THEN COALESCE(needs_human_since, ?) ELSE NULL END,
                bot_resumed_at = CASE WHEN ? THEN bot_resumed_at ELSE ? END, paused_until = ? WHERE session_id = ? AND chat_id = ?`,
            [paused ? 1 : 0, paused && waiting ? 1 : 0, Date.now(), paused ? 1 : 0, Date.now(), paused ? until : null, sessionId, chatId]
        );
        if (paused) await agentQueue.close(sessionId, chatId); // uma pessoa assumiu: o Muse não responde mais
    }

    async setOptOut(sessionId, chatId, optedOut) {
        await db.run('UPDATE leads SET opted_out = ? WHERE session_id = ? AND chat_id = ?', [optedOut ? 1 : 0, sessionId, chatId]);
        if (!optedOut) return suppression.remove(sessionId, chatId);
        await db.run("UPDATE followup_jobs SET status = 'cancelled' WHERE session_id = ? AND chat_id = ? AND status = 'pending'", [sessionId, chatId]);
    }
}

module.exports = new CrmService();
module.exports.OUTSIDE = OUTSIDE;
