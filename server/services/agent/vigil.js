/**
 * A máquina do Muse é suspensa quando fica parada, e aí nada roda nela: nem o gancho, nem o MultBot.
 * Aqui fica anotado quando ela sumiu e quando o plantão (a tarefa agendada que a mantém ocupada) passou.
 * Fica em arquivo porque às vezes ela volta como se tivesse sido reiniciada.
 */
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../../config');
const { localDate, localTime } = require('../../utils/dates');

const FILE = path.join(DATA_DIR, 'vigilia.json');
const MIN = 60000;
const GAP_MS = 30000; // o relógio bate a cada 5 s: um salto maior quer dizer que a máquina parou
const RESTART_MS = 90000; // religar leva alguns segundos; mais que isto, algo ficou fora do ar
const SAVE_MS = 20000;
const KEEP_MS = 7 * 86400000;
const NOTICE_MS = 5 * MIN; // abaixo disto quase ninguém percebe
const NOTICE_EVERY = 6 * 3600000;

const length = (ms) => {
    const minutes = Math.round(ms / MIN);
    if (minutes < 1) return `${Math.round(ms / 1000)} s`;
    return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};

class Vigil {
    constructor(file = FILE) {
        this.file = file;
        this.beat = null; // última vez em que o MultBot estava vivo
        this.sleeps = []; // [{ from, to, restarted }]
        this.rounds = []; // quando o plantão passou
        this.noticedAt = 0;
        this.savedAt = 0;
        try {
            const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
            const valid = (list) => (Array.isArray(list) ? list : []);
            this.beat = Number(saved.beat) || null;
            this.sleeps = valid(saved.sleeps).filter((s) => s?.to > s?.from);
            this.rounds = valid(saved.rounds).filter(Number.isFinite);
            this.noticedAt = Number(saved.noticedAt) || 0;
        } catch { /* primeira vez, ou a máquina parou no meio da gravação */ }
        this.restarting = !!this.beat;
    }

    save(now) {
        this.savedAt = now;
        this.sleeps = this.sleeps.filter((s) => s.to > now - KEEP_MS).slice(-200);
        this.rounds = this.rounds.filter((at) => at > now - KEEP_MS).slice(-3000);
        const { beat, sleeps, rounds, noticedAt } = this;
        try {
            fs.writeFileSync(`${this.file}.novo`, JSON.stringify({ beat, sleeps, rounds, noticedAt }), { mode: 0o600 });
            fs.renameSync(`${this.file}.novo`, this.file);
        } catch (err) {
            console.error('[Vigília]', err.message); // é só um registro: o atendimento segue
        }
    }

    /** Chamado a cada 5 s. Devolve o intervalo em que a máquina ficou parada, se acabou de voltar. */
    tick(now = Date.now()) {
        const gap = this.beat ? now - this.beat : 0;
        const restarted = this.restarting;
        this.restarting = false;
        const slept = gap > (restarted ? RESTART_MS : GAP_MS) ? { from: this.beat, to: now, restarted } : null;
        if (slept) this.sleeps.push(slept);
        this.beat = now;
        if (slept || restarted || now - this.savedAt >= SAVE_MS) this.save(now);
        return slept;
    }

    /** Desligado de propósito: o tempo parado não conta como sono. */
    close(now = Date.now()) {
        this.beat = null;
        this.save(now);
    }

    round(now = Date.now()) {
        this.rounds.push(now);
        this.save(now);
    }

    /** Uma frase para o dono, no máximo a cada seis horas. */
    notice(slept, now = Date.now()) {
        if (slept.to - slept.from < NOTICE_MS || now - this.noticedAt < NOTICE_EVERY) return null;
        this.noticedAt = now;
        this.save(now);
        return `A máquina do Muse ficou parada por ${length(slept.to - slept.from)}, das ${localTime(new Date(slept.from))} às ${localTime(new Date(slept.to))}. As mensagens que chegaram nesse tempo são respondidas agora. Se repetir, peça ao Muse: "confira o plantão do MultBot".`;
    }

    report(now = Date.now()) {
        const day = now - 86400000;
        const recent = this.sleeps.filter((s) => s.to > day);
        const total = recent.reduce((sum, s) => sum + s.to - Math.max(s.from, day), 0);
        const rounds = this.rounds.filter((at) => at > day);
        const gaps = rounds.slice(1).map((at, i) => at - rounds[i]).sort((a, b) => a - b);
        const last = this.rounds.at(-1);
        const when = (at) => `${localDate(new Date(at))} ${localTime(new Date(at))}`;
        const lines = [
            `Máquina parada nas últimas 24 h: ${recent.length ? `${recent.length} vez(es), ${length(total)} no total, a maior por ${length(Math.max(...recent.map((s) => s.to - s.from)))}` : 'nenhuma vez'}`,
            `Plantão: ${last ? `última passagem ${when(last)} (há ${length(now - last)}), ${rounds.length} em 24 h${gaps.length ? `, a cada ${length(gaps[Math.floor(gaps.length / 2)])}` : ''}` : 'nunca passou'}`
        ];
        const long = this.sleeps.filter((s) => s.to - s.from >= 2 * MIN).slice(-8);
        if (long.length) lines.push('Paradas de 2 minutos ou mais:', ...long.map((s) => `  ${when(s.from)} até ${when(s.to)} (${length(s.to - s.from)})${s.restarted ? ', voltou reiniciada' : ''}`));
        lines.push(`O que fazer: ${this.advice(now, last, long)}`);
        return lines.join('\n');
    }

    /** O mesmo, para o painel. */
    summary(now = Date.now()) {
        const day = now - 86400000;
        const recent = this.sleeps.filter((s) => s.to > day && s.to - s.from >= 2 * MIN);
        const last = this.rounds.at(-1) || null;
        return { plantao: last, ativo: !!last && now - last <= 20 * MIN, paradas: recent.length, parado: recent.reduce((sum, s) => sum + s.to - Math.max(s.from, day), 0) };
    }

    advice(now, last, long) {
        if (!last) return 'crie a tarefa agendada do plantão, como no AGENTS.md. Sem ela, a máquina dorme quando ninguém usa o Muse.';
        if (now - last > 20 * MIN) return 'a tarefa agendada do plantão parou. Veja se ela está ativa e se ainda há cota.';
        const first = this.rounds[0];
        // Dormiu mesmo com o plantão passando pouco antes: o intervalo está largo.
        const during = long.filter((s) => s.from > first && this.rounds.some((at) => at <= s.from && s.from - at < 20 * MIN));
        if (!during.length) return 'nada. O plantão está funcionando.';
        const late = during.filter((s) => s.to - s.from > 20 * MIN).length;
        return late
            ? 'a máquina dormiu entre duas passagens e a tarefa agendada não a acordou. Conte ao dono estes horários: a plataforma não está cumprindo a tarefa.'
            : 'a máquina ainda dorme entre duas passagens. Diminua o intervalo da tarefa agendada.';
    }
}

module.exports = { Vigil, length };
