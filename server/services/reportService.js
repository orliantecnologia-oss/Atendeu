/** Números do painel: o dia em meias horas, o resumo de hoje e os relatórios por período. */
const db = require('../db/database');
const learningService = require('./learningService');
const crmService = require('./crmService');
const { localDate } = require('../utils/dates');

const HALF = 1800000;
const DAY = 86400000;
const SIMULATED = 'simulado@multbot';
const TALK = `session_id = ? AND source IS NULL AND chat_id != '${SIMULATED}'`;
const midnight = (at = Date.now()) => new Date(at).setHours(0, 0, 0, 0);
/** O mesmo dia, n dias antes. Contar em horas erraria nas mudanças de horário de verão. */
const daysBefore = (start, n) => {
    const d = new Date(start);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() - n).getTime();
};
const median = (list) => {
    if (!list.length) return null;
    const sorted = [...list].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
};
const who = (author) => (author === 'dono' ? 'dono' : author === 'sistema' ? 'sistema' : 'muse'); // antes da versão 5 o autor não era gravado

/** Percorre as mensagens em ordem e entrega cada espera: da primeira sem resposta até alguém responder. */
function eachWait(rows, found) {
    let chat = null;
    let since = null;
    for (const m of rows) {
        if (m.chat_id !== chat) [chat, since] = [m.chat_id, null];
        if (m.role === 'user') since ??= m.timestamp;
        else if (since !== null && who(m.author) !== 'sistema') {
            found(m.timestamp - since, since, who(m.author));
            since = null;
        }
    }
}

/** O dia como nota de voz: o que chegou e o que saiu a cada meia hora, e o movimento esperado para o dia da semana. */
async function wave(sessionId, now = Date.now()) {
    const start = midnight(now);
    const bars = Array.from({ length: 48 }, () => ({ recebidas: 0, muse: 0, dono: 0, sistema: 0 }));
    const rows = await db.all(
        `SELECT CAST((timestamp - ?) / ${HALF} AS INTEGER) AS slot, role, author, COUNT(*) AS n FROM messages WHERE ${TALK} AND timestamp >= ? AND timestamp < ? GROUP BY slot, role, author`,
        [start, sessionId, start, start + DAY]
    );
    for (const r of rows) if (bars[r.slot]) bars[r.slot][r.role === 'user' ? 'recebidas' : who(r.author)] += r.n;
    const first = (await db.get(`SELECT MIN(timestamp) AS at FROM messages WHERE ${TALK}`, [sessionId])).at;
    const weeks = [1, 2, 3, 4].map((n) => daysBefore(start, n * 7)).filter((day) => first && day >= midnight(first));
    const expected = Array(48).fill(0);
    for (const day of weeks) {
        const past = await db.all(`SELECT CAST((timestamp - ?) / ${HALF} AS INTEGER) AS slot, COUNT(*) AS n FROM messages WHERE ${TALK} AND role = 'user' AND timestamp >= ? AND timestamp < ? GROUP BY slot`, [
            day, sessionId, day, day + DAY
        ]);
        for (const r of past) if (r.slot < 48) expected[r.slot] += r.n / weeks.length;
    }
    return { barras: bars, esperado: weeks.length ? expected.map((n) => Math.round(n * 10) / 10) : null };
}

async function dayNumbers(sessionId, from, to) {
    const rows = await db.all(`SELECT chat_id, role, author, timestamp FROM messages WHERE ${TALK} AND timestamp >= ? AND timestamp < ? ORDER BY chat_id, timestamp, id`, [sessionId, from, to]);
    const waits = [];
    eachWait(rows, (ms) => waits.push(ms));
    const chats = (filter) => new Set(rows.filter(filter).map((r) => r.chat_id)).size;
    const count = async (sql, params) => (await db.get(sql, params)).n || 0;
    return {
        conversas: chats((r) => r.role === 'user'),
        muse: chats((r) => r.role !== 'user' && who(r.author) === 'muse'),
        dono: chats((r) => r.role !== 'user' && who(r.author) === 'dono'),
        novos: await count(
            `SELECT COUNT(*) AS n FROM (SELECT MIN(timestamp) AS at FROM messages WHERE ${TALK} AND role = 'user' GROUP BY chat_id) WHERE at >= ? AND at < ?`, [sessionId, from, to]
        ),
        resposta: median(waits),
        agendados: await count("SELECT COUNT(*) AS n FROM scheduling_appointments WHERE session_id = ? AND status != 'cancelled' AND created_at >= ? AND created_at < ?", [sessionId, from, to]),
        vendas: await wonValue(sessionId, from, to)
    };
}

/** O que foi ganho: etapas de ganho do funil. Cada contato conta uma vez, com o valor atual dele. */
async function wonValue(sessionId, from, to) {
    const row = await db.get(
        `SELECT COUNT(*) AS n, COALESCE(SUM(v), 0) AS total FROM (
            SELECT e.chat_id, COALESCE(MAX(l.value), MAX(e.value), 0) AS v FROM stage_events e
            JOIN kanban_columns k ON k.id = e.to_stage AND k.kind = 'ganho'
            LEFT JOIN leads l ON l.session_id = e.session_id AND l.chat_id = e.chat_id
            WHERE e.session_id = ? AND e.created_at >= ? AND e.created_at < ? GROUP BY e.chat_id)`,
        [sessionId, from, to]
    );
    return { quantidade: row.n, total: row.total };
}

/** Hoje até agora, e ontem até esta mesma hora, para comparar o que é comparável. */
async function today(sessionId, now = Date.now()) {
    const start = midnight(now);
    const before = daysBefore(start, 1);
    return { hoje: await dayNumbers(sessionId, start, now + 1), ontem: await dayNumbers(sessionId, before, before + (now - start)) };
}

const cache = new Map();
async function report(sessionId, days, now = Date.now()) {
    const key = `${sessionId}:${days}:${localDate(new Date(now))}`;
    const ready = cache.get(key);
    if (ready && now - ready.at < 60000) return ready.data;
    const data = await build(sessionId, days, now);
    cache.clear();
    cache.set(key, { at: now, data });
    return data;
}

async function build(sessionId, days, now) {
    const from = daysBefore(midnight(now), days - 1);
    const before = daysBefore(from, days);
    const rows = await db.all(`SELECT chat_id, role, author, timestamp FROM messages WHERE ${TALK} AND timestamp >= ? ORDER BY chat_id, timestamp, id`, [sessionId, before]);
    const series = new Map();
    for (let i = 0; i < days; i++) series.set(localDate(new Date(daysBefore(midnight(now), days - 1 - i))), { recebidas: 0, muse: 0, dono: 0, sistema: 0, esperas: [] });
    const heat = Array.from({ length: 7 }, () => Array(24).fill(0));
    const totals = { atual: { chats: new Set(), muse: new Set(), dono: new Set(), recebidas: 0, enviadas: 0, esperas: [] }, anterior: { chats: new Set(), muse: new Set(), dono: new Set(), recebidas: 0, enviadas: 0, esperas: [] } };
    for (const m of rows) {
        const now_ = m.timestamp >= from;
        const side = now_ ? totals.atual : totals.anterior;
        const date = new Date(m.timestamp);
        const day = now_ && series.get(localDate(date));
        if (m.role === 'user') {
            side.chats.add(m.chat_id);
            side.recebidas++;
            if (day) day.recebidas++;
            if (now_) heat[date.getDay()][date.getHours()]++;
        } else {
            const author = who(m.author);
            side.enviadas++;
            if (author !== 'sistema') side[author].add(m.chat_id);
            if (day) day[author]++;
        }
    }
    eachWait(rows, (ms, since) => {
        (since >= from ? totals.atual : totals.anterior).esperas.push(ms);
        if (since >= from) series.get(localDate(new Date(since)))?.esperas.push(ms);
    });
    const close = (t) => ({
        conversas: t.chats.size,
        recebidas: t.recebidas,
        enviadas: t.enviadas,
        resposta: median(t.esperas),
        // De cada cem conversas que o Muse atendeu, em quantas ele não precisou do dono?
        sozinho: t.muse.size ? Math.round(([...t.muse].filter((c) => !t.dono.has(c)).length / t.muse.size) * 100) : null
    });
    const [won, wonBefore, funnel, ratings, gaps, ai, tags, orders, appointments] = await Promise.all([
        wonValue(sessionId, from, now + 1),
        wonValue(sessionId, before, from),
        funnelOf(sessionId, from),
        db.all('SELECT score, COUNT(*) AS n FROM ratings WHERE session_id = ? AND score IS NOT NULL AND answered_at >= ? GROUP BY score', [sessionId, from]),
        db.all("SELECT id, question, hits FROM ai_gaps WHERE session_id = ? AND status = 'open' ORDER BY hits DESC, updated_at DESC LIMIT 8", [sessionId]),
        learningService.overview(sessionId, days),
        db.all("SELECT t.value AS nome, COUNT(*) AS total FROM leads l, json_each(l.tags) t WHERE l.session_id = ? AND l.last_update >= ? GROUP BY t.value ORDER BY total DESC LIMIT 8", [sessionId, from]),
        db.get("SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS total FROM catalog_orders WHERE session_id = ? AND status NOT IN ('pending', 'cancelled') AND created_at >= ?", [sessionId, from]),
        db.all('SELECT status, COUNT(*) AS n FROM scheduling_appointments WHERE session_id = ? AND start_time >= ? AND start_time < ? GROUP BY status', [sessionId, from, now + 1])
    ]);
    const votes = ratings.reduce((sum, r) => sum + r.n, 0);
    return {
        dias: days,
        desde: from,
        serie: [...series].map(([dia, { esperas, ...n }]) => ({ dia, ...n, resposta: median(esperas) })),
        calor: heat,
        atual: { ...close(totals.atual), vendas: won },
        anterior: rows.some((m) => m.timestamp < from) ? { ...close(totals.anterior), vendas: wonBefore } : null, // sem histórico, não há o que comparar
        funil: funnel,
        notas: { media: votes ? Math.round((ratings.reduce((sum, r) => sum + r.score * r.n, 0) / votes) * 10) / 10 : null, total: votes, por: [1, 2, 3, 4, 5].map((s) => ratings.find((r) => r.score === s)?.n || 0) },
        perguntas: gaps.map((g) => ({ id: g.id, pergunta: g.question, vezes: g.hits })),
        eventos: ai.events,
        etiquetas: tags,
        pedidos: orders,
        agenda: Object.fromEntries(appointments.map((a) => [a.status, a.n]))
    };
}

/** Dos contatos que entraram no período, quantos chegaram a cada etapa (ou passaram dela). */
async function funnelOf(sessionId, from) {
    const stages = (await crmService.getColumns(sessionId)).filter((c) => c.kind !== 'perdido');
    const rows = await db.all(
        `SELECT chat_id, to_stage FROM stage_events WHERE session_id = ? AND created_at >= ?
         AND chat_id IN (SELECT chat_id FROM stage_events WHERE session_id = ? AND from_stage IS NULL AND created_at >= ?)`,
        [sessionId, from, sessionId, from]
    );
    const farthest = new Map();
    for (const r of rows) farthest.set(r.chat_id, Math.max(farthest.get(r.chat_id) ?? 0, stages.findIndex((s) => s.id === r.to_stage)));
    const reached = [...farthest.values()];
    return stages.map((s, i) => ({ id: s.id, nome: s.title, tipo: s.kind, total: reached.filter((n) => n >= i).length }));
}

/** Uma planilha com o período, para abrir no Excel. */
async function csv(sessionId, days) {
    const { serie } = await report(sessionId, days);
    const minutes = (ms) => (ms === null ? '' : (ms / 60000).toFixed(1).replace('.', ','));
    return ['Dia;Recebidas;Respondidas pelo Muse;Respondidas por você;Automáticas;Tempo de resposta (min)', ...serie.map((d) => [d.dia, d.recebidas, d.muse, d.dono, d.sistema, minutes(d.resposta)].join(';'))].join('\r\n');
}

module.exports = { wave, today, report, csv, median, eachWait, wonValue };
