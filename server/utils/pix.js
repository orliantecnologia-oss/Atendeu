/** Gera o "copia e cola" de um PIX estático (padrão BR Code), sem depender de gateway. */
function crc16(data) {
    let crc = 0xffff;
    for (let i = 0; i < data.length; i++) {
        crc ^= data.charCodeAt(i) << 8;
        for (let j = 0; j < 8; j++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
    return crc.toString(16).toUpperCase().padStart(4, '0');
}

const field = (id, value) => `${id}${String(value.length).padStart(2, '0')}${value}`;
const plain = (text, max) =>
    String(text || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9 ]/g, '')
        .trim()
        .slice(0, max);

function staticPixPayload({ key, amount, name, city }) {
    const body =
        field('00', '01') +
        field('26', field('00', 'br.gov.bcb.pix') + field('01', String(key).trim())) +
        field('52', '0000') +
        field('53', '986') +
        field('54', Number(amount).toFixed(2)) +
        field('58', 'BR') +
        field('59', plain(name, 25) || 'RECEBEDOR') +
        field('60', plain(city, 15) || 'BRASIL') +
        field('62', field('05', '***')) +
        '6304';
    return body + crc16(body);
}

module.exports = { staticPixPayload, crc16 };
