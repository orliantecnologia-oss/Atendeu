/** Telefones: os brasileiros podem vir sem o 55, e o WhatsApp guarda alguns sem o nono dígito. */

/** Só os dígitos, com o código do país. Devolve null quando não parece um telefone completo. */
function parsePhone(raw) {
    const text = String(raw ?? '').trim();
    let digits = text.replace(/\D/g, '');
    if (!text.startsWith('+') && (digits.length === 10 || digits.length === 11)) digits = `55${digits}`;
    return digits.length >= 10 && digits.length <= 15 ? digits : null;
}

/** Um número por linha, ou separados por vírgula. Recusa a lista inteira se algum estiver errado. */
function parsePhones(raw) {
    const items = (Array.isArray(raw) ? raw : String(raw ?? '').split(/[\n,;]+/)).map((item) => String(item).trim()).filter(Boolean);
    const phones = items.map((item) => {
        const phone = parsePhone(item);
        if (!phone) throw Object.assign(new Error(`"${item.slice(0, 40)}" não é um telefone com DDD. Separe os números por vírgula.`), { status: 400 });
        return phone;
    });
    return phones.filter((phone, i) => phones.findIndex((other) => samePhone(other, phone)) === i);
}

const canonical = (digits) => digits.replace(/^(55\d{2})9(\d{8})$/, '$1$2');
const samePhone = (a, b) => canonical(a) === canonical(b);

function formatPhone(digits) {
    const br = digits.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
    return br ? `+55 ${br[1]} ${br[2]}-${br[3]}` : `+${digits}`;
}

/** Como mostrar uma conversa: telefone para pessoas, o código para o resto. */
const formatChat = (chatId) => (chatId.endsWith('@s.whatsapp.net') ? formatPhone(chatId.split('@')[0]) : chatId);

module.exports = { parsePhone, parsePhones, samePhone, formatPhone, formatChat };
