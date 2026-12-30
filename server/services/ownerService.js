/** O dono pelo próprio WhatsApp: o resumo do dia e três palavras que ele pode mandar para si mesmo. */
const reportService = require('./reportService');
const radarService = require('./radarService');
const schedulingService = require('./schedulingService');
const { localDate, localTime } = require('../utils/dates');
const { describeMoment } = require('../utils/schedule');

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const duration = (ms) => (ms < 60000 ? `${Math.max(1, Math.round(ms / 1000))} s` : ms < 3600000 ? `${Math.round(ms / 60000)} min` : `${(ms / 3600000).toFixed(1).replace('.', ',')} h`);
const money = (value) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');

async function summary(config, now = Date.now()) {
    const { hoje } = await reportService.today(config.id, now);
    const radar = await radarService.list(config.id, now);
    const name = (r) => `• ${r.name || r.chat_id.split('@')[0]}: ${r.reasons[0].text.toLowerCase()}`;
    const waiting = radar.filter((r) => r.needs);
    const others = radar.filter((r) => !r.needs);
    const tomorrow = new Date(now).setHours(24, 0, 0, 0);
    const agenda = (await schedulingService.getAppointments(config.id, tomorrow, tomorrow + 86400000)).filter((a) => a.status !== 'cancelled');
    const lines = [`*Resumo de hoje${config.businessName ? `, ${config.businessName}` : ''}*`, ''];
    if (!hoje.conversas) lines.push('Ninguém escreveu hoje.');
    else {
        lines.push(`${plural(hoje.conversas, 'conversa', 'conversas')}, ${plural(hoje.novos, 'contato novo', 'contatos novos')}.`);
        if (hoje.muse) lines.push(`O Muse cuidou de ${hoje.muse}.`);
        if (hoje.resposta !== null) lines.push(`Tempo de resposta: ${duration(hoje.resposta)}.`);
    }
    if (hoje.agendados) lines.push(`${plural(hoje.agendados, 'horário marcado', 'horários marcados')}.`);
    if (hoje.vendas.quantidade) lines.push(`${plural(hoje.vendas.quantidade, 'negócio fechado', 'negócios fechados')}${hoje.vendas.total ? `, ${money(hoje.vendas.total)}` : ''}.`);
    if (waiting.length) lines.push('', `*${waiting.length === 1 ? 'Precisa' : 'Precisam'} de você:*`, ...waiting.slice(0, 5).map(name));
    if (others.length) lines.push('', '*Vale uma olhada:*', ...others.slice(0, 3).map(name));
    if (agenda.length) lines.push('', '*Amanhã:*', ...agenda.slice(0, 8).map((a) => `• ${localTime(new Date(a.start_time))} ${a.customer_name || 'Sem nome'}, ${a.service_name}`));
    return lines.join('\n');
}

const own = (sock) => `${sock.user.id.split(/[:@]/)[0]}@s.whatsapp.net`;

/** Uma vez por dia, na hora que o dono escolheu. */
async function sendDue(manager, now = Date.now()) {
    for (const [sessionId, { config, connection }] of manager.sessions) {
        const { enabled, time, last } = config.summary || {};
        const today = localDate(new Date(now));
        const clock = localTime(new Date(now));
        // Ligou a máquina muito depois da hora: o resumo de hoje já não ajuda.
        if (!enabled || last === today || clock < time || clock > `${String(Math.min(Number(time.slice(0, 2)) + 3, 23)).padStart(2, '0')}:59` || !connection.isConnected) continue;
        await manager.updateSessionConfig(sessionId, { summary: { ...config.summary, last: today } });
        const sock = connection.getSocket();
        await sock.sendMessage(own(sock), { text: await summary(config, now) });
    }
}

/** Mensagem do dono para ele mesmo. Fora destas palavras, é um lembrete particular: nada é lido nem gravado. */
async function handle(manager, sessionId, text) {
    const session = manager.getSession(sessionId);
    const word = String(text || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f.!]/g, '');
    const pause = word.match(/^pausar(?: (?:por )?(\d{1,2}) ?h(?:oras?)?)?$/);
    let answer;
    if (word === 'resumo') answer = await summary(session.config);
    else if (word === 'ligar') {
        await manager.updateSessionConfig(sessionId, { active: true });
        answer = 'Pronto. O Muse voltou a responder.';
    } else if (word === 'desligar') {
        await manager.updateSessionConfig(sessionId, { active: false });
        answer = 'Pronto. O Muse parou de responder. Para voltar, mande LIGAR.';
    } else if (pause) {
        const until = Date.now() + (Number(pause[1]) || 1) * 3600000;
        await manager.updateSessionConfig(sessionId, { active: true, pausedUntil: until });
        answer = `O Muse volta a responder ${describeMoment(until)}.`;
    } else return false;
    const sock = session.connection.getSocket();
    await sock.sendMessage(own(sock), { text: answer });
    return true;
}

module.exports = { summary, sendDue, handle };
