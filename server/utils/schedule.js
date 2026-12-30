/** Horário de atendimento, janela de envio e limite diário. Funções puras: recebem o relógio de fora. */
const { localTime, WEEKDAYS } = require('./dates');
const { parsePhones } = require('./phone');

const DAY = 86400000;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

// Número recém-conectado que dispara muito é o caso clássico de bloqueio: o limite sobe com a idade.
const WARMUP_STEPS = [
    { days: 0, cap: 20 },
    { days: 4, cap: 50 },
    { days: 8, cap: 100 },
    { days: 15, cap: 200 },
    { days: 31, cap: Infinity }
];

const at = (base, dayOffset, time) => {
    const [hour, minute] = time.split(':').map(Number);
    return new Date(base.getFullYear(), base.getMonth(), base.getDate() + dayOffset, hour, minute).getTime();
};

/** Intervalo do expediente que começa em `dayOffset`; terminar antes de começar significa virar a noite. */
function shift(hours, now, dayOffset) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset);
    const rule = hours.days?.[day.getDay()];
    if (!rule?.open || !TIME.test(rule.start) || !TIME.test(rule.end)) return null;
    return { start: at(now, dayOffset, rule.start), end: at(now, dayOffset + (rule.end <= rule.start ? 1 : 0), rule.end) };
}

/** O dono deixou o Muse respondendo? Uma pausa com hora para acabar vale até essa hora. */
const isOn = (config, now = Date.now()) => !!config?.active && !(config.pausedUntil > now);

function isOpen(hours, now = new Date()) {
    if (!hours?.enabled) return true;
    return [-1, 0].some((offset) => {
        const s = shift(hours, now, offset);
        return s && now >= s.start && now < s.end;
    });
}

function nextOpening(hours, now = new Date()) {
    for (let offset = 0; offset <= 7; offset++) {
        const s = shift(hours, now, offset);
        if (s && s.start > now) return s.start;
    }
    return null;
}

function describeMoment(timestamp, now = new Date()) {
    const date = new Date(timestamp);
    const days = Math.round((at(date, 0, '00:00') - at(now, 0, '00:00')) / DAY);
    const day = days === 0 ? 'hoje' : days === 1 ? 'amanhã' : WEEKDAYS[date.getDay()].toLowerCase();
    return `${day} às ${localTime(date)}`;
}

const describeHours = (hours) =>
    WEEKDAYS.map((name, i) => {
        const rule = hours.days?.[i];
        return `${name}: ${rule?.open ? `${rule.start} às ${rule.end}` : 'fechado'}`;
    }).join('; ');

function warmupCap(since, now = Date.now()) {
    if (!since) return Infinity;
    const age = Math.max(0, Math.floor((now - since) / DAY));
    return WARMUP_STEPS.filter((s) => age >= s.days).at(-1).cap;
}

const dailyCap = (pacing, now) => Math.min(warmupCap(pacing?.warmupSince, now), pacing?.dailyLimit || Infinity);

/** Decide se um envio iniciado pela empresa (campanha, follow-up) pode sair agora ou quando deve sair. */
function canSend(pacing, sentToday, now = new Date()) {
    const windowed = pacing?.windowEnabled && TIME.test(pacing.start) && TIME.test(pacing.end);
    const cap = dailyCap(pacing, now.getTime());
    const windowOn = (offset) => {
        const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
        if (!windowed) return { start: at(now, offset, '08:00'), end: Infinity };
        if (day.getDay() === 0 && !pacing.sunday) return null;
        return { start: at(now, offset, pacing.start), end: at(now, offset, pacing.end) };
    };
    const next = (from) => {
        for (let offset = from; offset <= 8; offset++) {
            const w = windowOn(offset);
            if (w && w.start > now) return w.start;
        }
        return now.getTime() + DAY;
    };

    if (sentToday >= cap) return { ok: false, until: next(1), reason: `limite de ${cap} envios por dia atingido` };
    if (windowed) {
        const today = windowOn(0);
        if (!today || now < today.start || now >= today.end) {
            return { ok: false, until: next(0), reason: `fora do horário de envio (${pacing.start} às ${pacing.end})` };
        }
    }
    return { ok: true };
}

const invalid = (message) => Object.assign(new Error(message), { status: 400 });
const checkTime = (value) => {
    if (!TIME.test(value)) throw invalid('Horário inválido. Use o formato 08:00.');
    return value;
};

const clip = (value, max) => String(value ?? '').trim().slice(0, max);
const between = (value, min, max, fallback) => Math.min(Math.max(Number.isFinite(Number(value)) && value !== '' && value !== null ? Number(value) : fallback, min), max);
// Tamanho máximo de cada texto livre da configuração.
const TEXTS = {
    name: 80, ownerName: 80, businessName: 80, businessKind: 40, signature: 60, systemPrompt: 12000, knowledgeText: 12000,
    objective: 1000, restrictions: 2000, tone: 300, efipay_pix_key: 100, pixName: 60, webhookUrl: 500, apiExternalKey: 200, voiceProblem: 300
};
const ONE_OF = {
    audience: ['list', 'all'], agentMode: ['auto', 'approve'], replyMode: ['texto', 'audio', 'misto', 'espelhar'],
    length: ['', 'curta', 'media', 'completa'], emojis: ['', 'nunca', 'poucos', 'livre']
};
const FLAGS = ['active', 'allowGroups', 'catalogEnabled', 'schedulingEnabled', 'webhookEnabled', 'crmActive', 'setupDone'];

/** Confere e enxuga os ajustes antes de gravar na sessão. Só mexe nos campos presentes. */
function normalizeSettings(changes) {
    const next = { ...changes };
    for (const [key, max] of Object.entries(TEXTS)) if (next[key] !== undefined) next[key] = clip(next[key], max);
    for (const [key, options] of Object.entries(ONE_OF)) if (next[key] !== undefined && !options.includes(next[key])) next[key] = options[0];
    for (const key of FLAGS) if (next[key] !== undefined) next[key] = !!next[key];
    for (const key of ['authorized', 'blocked']) if (next[key] !== undefined) next[key] = parsePhones(next[key]);
    if (next.active !== undefined && next.pausedUntil === undefined) next.pausedUntil = null; // ligar ou desligar encerra a pausa
    if (next.pausedUntil) next.pausedUntil = Number(next.pausedUntil) > Date.now() ? Math.min(Number(next.pausedUntil), Date.now() + 30 * DAY) : null;
    if (next.brandColor !== undefined) next.brandColor = between(Math.round(next.brandColor), 0, 5, 0);
    if (next.serviceMinutes !== undefined) next.serviceMinutes = between(Math.round(next.serviceMinutes), 5, 480, 60);
    if (next.manualPauseHours !== undefined) next.manualPauseHours = between(next.manualPauseHours, 0, 720, 2);
    if (next.voice !== undefined) next.voice = { name: clip(next.voice?.name, 80), style: clip(next.voice?.style, 300) };
    if (next.hours !== undefined) {
        const h = next.hours || {};
        next.hours = {
            enabled: !!h.enabled,
            mode: h.mode === 'message' ? 'message' : 'ai',
            message: clip(h.message, 1000),
            days: Array.from({ length: 7 }, (_, i) => {
                const d = h.days?.[i] || {};
                return { open: !!d.open, start: checkTime(d.start || '08:00'), end: checkTime(d.end || '18:00') };
            })
        };
        if (next.hours.enabled && !next.hours.days.some((d) => d.open)) throw invalid('Escolha ao menos um dia de atendimento.');
    }
    if (next.pacing !== undefined) {
        const p = next.pacing || {};
        next.pacing = {
            windowEnabled: !!p.windowEnabled,
            start: checkTime(p.start || '08:00'),
            end: checkTime(p.end || '20:00'),
            sunday: !!p.sunday,
            dailyLimit: Math.min(Math.max(parseInt(p.dailyLimit, 10) || 0, 0), 100000),
            warmupSince: Number(p.warmupSince) > 0 ? Math.min(Number(p.warmupSince), Date.now()) : null
        };
        if (next.pacing.end <= next.pacing.start) throw invalid('O fim da janela de envio precisa ser depois do início.');
    }
    if (next.reminders !== undefined) {
        const r = next.reminders || {};
        next.reminders = { enabled: !!r.enabled, hours: between(r.hours, 1, 72, 24), text: clip(r.text, 1000) };
        if (next.reminders.enabled && !next.reminders.text) throw invalid('Escreva o texto do lembrete.');
    }
    if (next.rating !== undefined) {
        const r = next.rating || {};
        next.rating = { enabled: !!r.enabled, hours: between(r.hours, 1, 48, 3), text: clip(r.text, 600) };
        if (next.rating.enabled && !next.rating.text) throw invalid('Escreva a pergunta da nota.');
    }
    if (next.summary !== undefined) {
        const r = next.summary || {};
        next.summary = { enabled: !!r.enabled, time: checkTime(r.time || '19:00'), last: clip(r.last, 10) };
    }
    if (next.tagColors !== undefined) {
        const entries = Object.entries(next.tagColors || {}).slice(0, 200).map(([tag, color]) => [clip(tag, 40), between(Math.round(color), 0, 7, 0)]);
        next.tagColors = Object.fromEntries(entries.filter(([tag]) => tag));
    }
    if (next.guardrails !== undefined) next.guardrails = next.guardrails !== false;
    return next;
}

module.exports = { isOn, isOpen, nextOpening, describeMoment, describeHours, warmupCap, dailyCap, canSend, normalizeSettings };
