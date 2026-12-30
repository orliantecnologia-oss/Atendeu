/**
 * Comandos que o Muse anexa à resposta, como [[ADD_CART: id=abc, qty=2]].
 * A extração vem antes da limpeza de Markdown, que apagaria os "_" dos nomes.
 */
const SCHEMAS = {
    AGENDAR: ['data', 'hora', 'nome', 'cpf', 'endereco', 'servico'],
    CONFIRMAR_AGENDAMENTO: [],
    CANCELAR_AGENDAMENTO: ['data', 'hora'],
    RETOMAR: ['data', 'hora', 'motivo'],
    OUVI: ['id', 'text'],
    ADD_CART: ['id', 'qty'],
    REMOVE_CART: ['nome'],
    CONFIRM_ORDER: ['address', 'payment'],
    CANCEL_ORDER: [],
    MOVE_LEAD: ['col_id'],
    UPDATE_LEAD: ['name', 'email', 'temp', 'summary', 'value'],
    TAG: ['action', 'name'],
    SENTIMENT: ['sentiment'],
    ENROLL: ['seq_id'],
    REMINDER: ['date', 'text'],
    AUTOPAY: ['product_id'],
    PAUSE_BOT: ['reason'],
    NOTE: ['text'],
    UNKNOWN: ['question']
};

function parseParams(name, raw) {
    const text = (raw || '').trim();
    if (!text) return {};
    const params = {};

    if (/^[a-z_]+\s*=/i.test(text)) {
        // Só separa em vírgulas seguidas de "chave=", para preservar "Rua A, 10".
        for (const part of text.split(/[,;]\s*(?=[a-z_]+\s*=)/i)) {
            const at = part.indexOf('=');
            params[part.slice(0, at).trim().toLowerCase()] = part.slice(at + 1).trim();
        }
        return params;
    }

    const keys = SCHEMAS[name];
    const values = text.split(',').map((v) => v.trim());
    keys.forEach((key, i) => {
        if (values[i] === undefined) return;
        params[key] = i === keys.length - 1 ? values.slice(i).join(', ') : values[i];
    });
    return params;
}

function stripMarkdown(text) {
    return text
        .replace(/```[a-z]*\n?/gi, '')
        .replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1: $2')
        .replace(/^#{1,6}\s+/gm, '')
        .replace(/\*\*(.+?)\*\*/g, '$1')
        .replace(/`([^`\n]+)`/g, '$1');
}

/** Separa o texto que vai para o cliente dos comandos que o sistema executa. */
function parseResponse(rawText) {
    const text = String(rawText || '').replace(/<think>[\s\S]*?<\/think>/gi, '');
    const commands = [];
    const visible = text
        .replace(/\[\[\s*([A-Z_]+)\s*(?::([\s\S]*?))?\]\]/g, (_, name, raw) => {
            if (SCHEMAS[name]) commands.push({ name, params: parseParams(name, raw) });
            return '';
        })
        // Resposta cortada no limite de tokens: não mostrar meio comando ao cliente.
        .replace(/\[\[[\s\S]*$/, '');
    return { text: stripMarkdown(visible).replace(/\n{3,}/g, '\n\n').trim(), commands };
}

module.exports = { parseResponse, SCHEMAS };
