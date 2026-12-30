/** Uma linha de planilha para o Excel em português. Célula que começa com = + - @ seria lida como fórmula. */
const cell = (value) => {
    const text = String(value ?? '');
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return /[;"\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};
const csvLine = (values) => values.map(cell).join(';');

module.exports = { csvLine };
