/** Troca {nome}, {primeiro_nome} e outras variáveis pelo que se sabe do contato. */
const slug = (name) =>
    String(name)
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');

const variablesIn = (text) => [...String(text || '').matchAll(/\{([^{}\n]{1,40})\}/g)].map((m) => slug(m[1]));

/** Um telefone no lugar do nome não serve para chamar ninguém. */
const personal = (name) => (/[a-zà-ú]/i.test(name || '') ? String(name).trim() : '');

function fill(text, { name = '', phone = '', vars = {} }) {
    const known = personal(name);
    const values = { ...vars, nome: known, name: known, primeiro_nome: known.split(/\s+/)[0], telefone: phone };
    return String(text || '')
        .replace(/[ \t]*\{([^{}\n]{1,40})\}/g, (all, key) => {
            const value = values[slug(key)];
            return value ? all.replace(/\{.*\}/, () => value) : ''; // sem valor, some junto com o espaço: "Oi {nome}!" vira "Oi!"
        })
        .trim();
}

module.exports = { fill, slug, variablesIn };
