const pad = (n) => String(n).padStart(2, '0');
const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

/** Data local (YYYY-MM-DD). toISOString() devolve o dia seguinte depois das 21h no Brasil. */
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Converte data e hora locais em timestamp; lança erro se forem inválidas. */
function parseLocal(date, time) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !/^\d{1,2}:\d{2}$/.test(time || '')) {
        throw new Error('Data ou hora inválida.');
    }
    const ts = new Date(`${date}T${time.padStart(5, '0')}:00`).getTime();
    if (Number.isNaN(ts)) throw new Error('Data ou hora inválida.');
    return ts;
}

module.exports = { localDate, localTime, parseLocal, WEEKDAYS };
