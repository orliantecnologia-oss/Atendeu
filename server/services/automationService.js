const { randomUUID } = require('crypto');
const { AsyncLocalStorage } = require('async_hooks');
const db = require('../db/database');
const { bus } = require('./events');
const crmService = require('./crmService');
const chatService = require('./chatService');
const pacing = require('./pacingService');
const followupService = require('./followupService');
const notificationService = require('./notificationService');
const webhookDispatcher = require('./webhookDispatcher');
const { assertSafeUrl } = require('../utils/netGuard');
const { fold } = require('../utils/text');
const { fill } = require('../utils/fill');
const agentQueue = require('./agent/queue');

const TRIGGERS = [
    'new_lead', 'message', 'tag_added', 'stage_changed', 'order_confirmed', 'appointment_created', 'human_requested', 'link_used', 'campaign_reply', 'rating'
];
const FIELDS = ['message', 'temperature', 'sentiment', 'stage', 'tags', 'name', 'total', 'value', 'score'];
const OPERATORS = ['eq', 'neq', 'contains', 'not_contains', 'gte', 'lte'];
const MAX_COOLDOWN = 720;

const invalid = (message) => Object.assign(new Error(message), { status: 400 });
const skip = (reason) => Object.assign(new Error(reason), { skipped: true });

// O que uma automação faz não dispara outra: sem isso, "ganhou etiqueta A -> põe B" e o inverso nunca parariam.
const running = new AsyncLocalStorage();

function matches({ field, op, value }, facts) {
    const actual = facts[field];
    const wanted = fold(value);
    if (op === 'gte' || op === 'lte') {
        if (actual === null || actual === undefined) return false;
        const [a, b] = [Number(actual), Number(String(value).replace(',', '.'))];
        return Number.isFinite(a) && Number.isFinite(b) && (op === 'gte' ? a >= b : a <= b);
    }
    const values = (Array.isArray(actual) ? actual : [actual]).map(fold);
    const hit =
        op === 'eq' || op === 'neq'
            ? values.includes(wanted)
            : wanted.split(',').map((w) => w.trim()).filter(Boolean).some((w) => values.some((v) => (field === 'tags' ? v === w : v.includes(w))));
    return op === 'neq' || op === 'not_contains' ? !hit : hit;
}

class AutomationService {
    constructor() {
        this.sessionManager = null;
        this.tails = new Map(); // uma automação por vez em cada sessão: o intervalo por contato depende disso
        bus.on('event', (event) => this.handle(event));
    }

    init(sessionManager) {
        this.sessionManager = sessionManager;
    }

    handle(event) {
        if (running.getStore() || event.chatId?.endsWith('@g.us')) return; // grupos não são contatos
        const tail = (this.tails.get(event.sessionId) || Promise.resolve())
            .then(() => this.process(event))
            .catch((err) => console.error('[Automação]', err.message));
        this.tails.set(event.sessionId, tail);
        tail.then(() => this.tails.get(event.sessionId) === tail && this.tails.delete(event.sessionId));
    }

    async process({ type, sessionId, chatId, data }) {
        const rules = await db.all('SELECT * FROM automations WHERE session_id = ? AND trigger_type = ? AND is_active = 1 ORDER BY created_at', [sessionId, type]);
        if (!rules.length) return;
        for (const rule of rules.map(parse)) {
            const lead = await crmService.getLead(sessionId, chatId);
            if (!lead) return;
            const facts = {
                message: data.message || '',
                temperature: lead.temperature,
                sentiment: lead.sentiment,
                stage: lead.status,
                tags: lead.tags,
                name: lead.name,
                total: data.total ?? null,
                value: lead.value ?? null,
                score: data.score ?? null
            };
            if (rule.trigger_value) {
                const target = { message: ['message', 'contains'], tag_added: ['tag', 'eq'], stage_changed: ['stage', 'eq'], link_used: ['link', 'eq'] }[type];
                if (target && !matches({ field: target[0], op: target[1], value: rule.trigger_value }, { ...facts, tag: data.tag, link: data.link })) continue;
            }
            if (!rule.conditions.every((c) => matches(c, facts))) continue;
            if (rule.cooldown_hours > 0) {
                const recent = await db.get('SELECT 1 FROM automation_runs WHERE automation_id = ? AND chat_id = ? AND created_at > ?', [
                    rule.id, chatId, Date.now() - rule.cooldown_hours * 3600000
                ]);
                if (recent) continue;
            }
            await running.run(true, () => this.execute(rule, { sessionId, chatId, lead, data }));
        }
    }

    async execute(rule, context) {
        const id = randomUUID();
        const results = [];
        // Registrada antes de agir: se o servidor cair no meio, o cliente não recebe tudo de novo.
        await db.run("INSERT INTO automation_runs (id, session_id, automation_id, chat_id, status, results, created_at) VALUES (?, ?, ?, ?, 'running', '[]', ?)", [
            id, context.sessionId, rule.id, context.chatId, Date.now()
        ]);
        for (const action of rule.actions) {
            try {
                await ACTIONS[action.type].run(action.value, { ...context, rule, sessionManager: this.sessionManager });
                results.push({ type: action.type, status: 'ok' });
            } catch (err) {
                results.push({ type: action.type, status: err.skipped ? 'skipped' : 'failed', detail: err.message });
            }
        }
        const status = results.some((r) => r.status === 'failed') ? 'failed' : results.every((r) => r.status === 'skipped') ? 'skipped' : 'ok';
        await db.run('UPDATE automation_runs SET status = ?, results = ? WHERE id = ?', [status, JSON.stringify(results), id]);
    }

    // --- CADASTRO ---
    async list(sessionId) {
        const rows = await db.all(
            `SELECT a.*, (SELECT COUNT(*) FROM automation_runs r WHERE r.automation_id = a.id) AS runs,
                (SELECT MAX(created_at) FROM automation_runs r WHERE r.automation_id = a.id) AS last_run
             FROM automations a WHERE a.session_id = ? ORDER BY a.created_at DESC`,
            [sessionId]
        );
        return rows.map(parse);
    }

    async validate(input) {
        const name = String(input.name || '').trim().slice(0, 120);
        if (!name) throw invalid('Dê um nome para a automação.');
        if (!TRIGGERS.includes(input.trigger_type)) throw invalid('Escolha quando a automação deve rodar.');
        const conditions = Array.isArray(input.conditions) ? input.conditions : [];
        const actions = Array.isArray(input.actions) ? input.actions : [];
        if (conditions.length > 10 || actions.length > 10) throw invalid('Use no máximo 10 condições e 10 ações.');
        if (!actions.length) throw invalid('Adicione ao menos uma ação.');
        for (const c of conditions) {
            if (!FIELDS.includes(c?.field) || !OPERATORS.includes(c?.op) || String(c.value ?? '').trim() === '') throw invalid('Há uma condição incompleta.');
        }
        const clean = [];
        for (const a of actions) {
            const type = Object.hasOwn(ACTIONS, a?.type) && ACTIONS[a.type];
            if (!type) throw invalid('Há uma ação desconhecida.');
            const value = String(a.value ?? '').trim().slice(0, 2000);
            if (type.needsValue && !value) throw invalid('Há uma ação incompleta.');
            if (a.type === 'webhook') await assertSafeUrl(value).catch((err) => { throw invalid(`Webhook: ${err.message}`); });
            clean.push({ type: a.type, value });
        }
        const cooldown = Math.min(Math.max(parseInt(input.cooldown_hours, 10) || 0, 0), MAX_COOLDOWN);
        // Sem intervalo, responder a cada mensagem vira um laço infinito quando o outro lado também é um robô.
        if (input.trigger_type === 'message' && !cooldown && clean.some((a) => ['send_message', 'enroll', 'ask_muse'].includes(a.type))) {
            throw invalid('Para enviar mensagem a cada mensagem recebida, espere ao menos 1 hora antes de repetir com o mesmo contato.');
        }
        return {
            name,
            trigger_type: input.trigger_type,
            trigger_value: String(input.trigger_value || '').trim().slice(0, 300),
            conditions: JSON.stringify(conditions.map(({ field, op, value }) => ({ field, op, value: String(value).trim().slice(0, 300) }))),
            actions: JSON.stringify(clean),
            cooldown_hours: cooldown
        };
    }

    async save(sessionId, id, input) {
        const v = await this.validate(input);
        const values = [v.name, v.trigger_type, v.trigger_value, v.conditions, v.actions, v.cooldown_hours];
        if (id) {
            const { changes } = await db.run(
                'UPDATE automations SET name = ?, trigger_type = ?, trigger_value = ?, conditions = ?, actions = ?, cooldown_hours = ? WHERE id = ? AND session_id = ?',
                [...values, id, sessionId]
            );
            if (!changes) throw Object.assign(new Error('Automação não encontrada.'), { status: 404 });
        } else {
            id = randomUUID();
            // Nasce desligada: quem cria revisa antes de ela mandar mensagem para clientes.
            await db.run(
                `INSERT INTO automations (name, trigger_type, trigger_value, conditions, actions, cooldown_hours, id, session_id, is_active, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
                [...values, id, sessionId, Date.now()]
            );
        }
        return parse(await db.get('SELECT * FROM automations WHERE id = ?', [id]));
    }

    toggle(sessionId, id, active) {
        return db.run('UPDATE automations SET is_active = ? WHERE id = ? AND session_id = ?', [active ? 1 : 0, id, sessionId]);
    }

    async remove(sessionId, id) {
        await db.run('DELETE FROM automation_runs WHERE automation_id = ?', [id]);
        await db.run('DELETE FROM automations WHERE id = ? AND session_id = ?', [id, sessionId]);
    }

    async runs(sessionId) {
        const rows = await db.all(
            `SELECT r.id, r.status, r.results, r.created_at, r.chat_id, a.name AS automation, l.name AS customer
             FROM automation_runs r JOIN automations a ON a.id = r.automation_id
             LEFT JOIN leads l ON l.session_id = r.session_id AND l.chat_id = r.chat_id
             WHERE r.session_id = ? ORDER BY r.created_at DESC LIMIT 50`,
            [sessionId]
        );
        return rows.map((r) => ({ ...r, results: JSON.parse(r.results || '[]') }));
    }
}

function parse(row) {
    return { ...row, conditions: JSON.parse(row.conditions || '[]'), actions: JSON.parse(row.actions || '[]') };
}

const fillFor = (text, { lead, chatId, data }) =>
    fill(text, {
        name: lead.name,
        phone: chatId.split('@')[0],
        vars: { total: data.total != null ? `R$ ${Number(data.total).toFixed(2).replace('.', ',')}` : '' }
    });

const ACTIONS = {
    add_tag: { needsValue: true, run: (value, c) => crmService.addTag(c.sessionId, c.chatId, value) },
    remove_tag: { needsValue: true, run: (value, c) => crmService.removeTag(c.sessionId, c.chatId, value) },
    move_lead: {
        needsValue: true,
        async run(value, c) {
            const columns = await crmService.getColumns(c.sessionId);
            if (!columns.some((col) => col.id === value)) throw new Error('A etapa escolhida não existe mais.');
            await crmService.updateLeadStatus(c.sessionId, c.chatId, value);
        }
    },
    send_message: {
        needsValue: true,
        async run(value, c) {
            const session = c.sessionManager?.getSession(c.sessionId);
            if (!session?.connection.isConnected) throw new Error('WhatsApp desconectado.');
            const live = await pacing.isLive(c.sessionId, c.chatId);
            if (!live) {
                if (c.lead.opted_out) throw skip('O contato pediu para não receber mensagens.');
                const gate = await pacing.check(c.sessionId, session.config);
                if (!gate.ok) throw skip(`Não enviada: ${gate.reason}.`);
            }
            await chatService.sendText(c.sessionId, c.chatId, fillFor(value, c), 'sistema', c.sessionManager);
            if (!live) await pacing.record(c.sessionId);
        }
    },
    create_task: {
        needsValue: true,
        run: (value, c) => notificationService.addTask(c.sessionId, c.chatId, fillFor(value, c), Date.now() + 86400000)
    },
    notify: { needsValue: true, run: (value, c) => notificationService.create(c.sessionId, 'automation', fillFor(value, c), c.chatId) },
    // O Muse escreve com o contexto da conversa, no lugar de um texto pronto.
    ask_muse: {
        needsValue: true,
        async run(value, c) {
            if (c.lead.opted_out) throw skip('O contato pediu para não receber mensagens.');
            await agentQueue.openTask(c.sessionId, c.chatId, fillFor(value, c), { direct: true });
        }
    },
    enroll: { needsValue: true, run: (value, c) => followupService.enrollLead(c.sessionId, c.lead.id, c.chatId, value) },
    pause_bot: {
        needsValue: false,
        async run(_, c) {
            await crmService.setBotPaused(c.sessionId, c.chatId, true, { waiting: true });
            await notificationService.create(c.sessionId, 'human_request', `Atenda ${c.lead.name || 'o contato'}: ${c.rule.name}`, c.chatId);
        }
    },
    webhook: {
        needsValue: true,
        run: (value, c) =>
            webhookDispatcher.dispatch(
                value,
                {
                    event: 'automation',
                    automation: c.rule.name,
                    sessionId: c.sessionId,
                    contact: { phone: c.chatId.split('@')[0], name: c.lead.name, email: c.lead.email, tags: c.lead.tags, stage: c.lead.status },
                    data: c.data
                },
                c.sessionManager?.getSession(c.sessionId)?.config.apiExternalKey
            )
    }
};

module.exports = new AutomationService();
