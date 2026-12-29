const db = require('../db/database');
const notificationService = require('./notificationService');
const { localDate } = require('../utils/dates');

const PURPOSES = {
    reply: 'Respostas aos clientes',
    qualify: 'Classificação de leads',
    order: 'Leitura de pedidos',
    audio: 'Transcrição de áudio',
    copilot: 'Copiloto e sugestões',
    test: 'Laboratório de testes'
};

/** Identifica quem paga a chamada e para que ela serve. */
const track = (config, purpose) => ({ sessionId: config.id, purpose, budget: Number(config.aiBudgetUsd) || 0 });

async function monthCost(sessionId, month = localDate().slice(0, 7)) {
    const row = await db.get('SELECT SUM(cost) AS cost FROM ai_usage WHERE session_id = ? AND day LIKE ?', [sessionId, `${month}-%`]);
    return row?.cost || 0;
}

async function assertBudget({ sessionId, budget }) {
    if (!budget || (await monthCost(sessionId)) < budget) return;
    throw Object.assign(new Error('O limite mensal de gasto com IA foi atingido. Aumente em Proteção & Ritmo.'), { code: 'AI_BUDGET', status: 409 });
}

async function record({ sessionId, purpose, budget }, usage) {
    // A OpenRouter devolve o custo em créditos (1 crédito = US$ 1). Sem ele, a chamada conta como "sem preço".
    const cost = Number(usage?.cost);
    const priced = Number.isFinite(cost);
    await db.run(
        `INSERT INTO ai_usage (session_id, day, purpose, calls, tokens_in, tokens_out, cost, unpriced) VALUES (?, ?, ?, 1, ?, ?, ?, ?)
         ON CONFLICT(session_id, day, purpose) DO UPDATE SET calls = calls + 1, tokens_in = tokens_in + excluded.tokens_in,
            tokens_out = tokens_out + excluded.tokens_out, cost = cost + excluded.cost, unpriced = unpriced + excluded.unpriced`,
        [sessionId, localDate(), purpose, usage?.prompt_tokens || 0, usage?.completion_tokens || 0, priced ? cost : 0, priced ? 0 : 1]
    );
    if (!budget || !cost) return;
    const total = await monthCost(sessionId);
    for (const [share, text] of [[1, 'O limite mensal de IA foi atingido: as respostas automáticas estão paradas.'], [0.8, 'A IA já usou 80% do limite mensal.']]) {
        if (total >= budget * share && total - cost < budget * share) {
            await notificationService.create(sessionId, 'ai_budget', text);
            break;
        }
    }
}

async function summary(sessionId, days = 30) {
    const since = localDate(new Date(Date.now() - (days - 1) * 86400000));
    const [byPurpose, byDay, month] = await Promise.all([
        db.all(
            `SELECT purpose, SUM(calls) AS calls, SUM(tokens_in) AS tokensIn, SUM(tokens_out) AS tokensOut, SUM(cost) AS cost, SUM(unpriced) AS unpriced
             FROM ai_usage WHERE session_id = ? AND day >= ? GROUP BY purpose ORDER BY cost DESC, calls DESC`,
            [sessionId, since]
        ),
        db.all('SELECT day, SUM(cost) AS cost, SUM(calls) AS calls FROM ai_usage WHERE session_id = ? AND day >= ? GROUP BY day ORDER BY day', [sessionId, since]),
        monthCost(sessionId)
    ]);
    return { monthCost: month, byPurpose: byPurpose.map((r) => ({ ...r, label: PURPOSES[r.purpose] || r.purpose })), byDay };
}

module.exports = { track, assertBudget, record, monthCost, summary };
