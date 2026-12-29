/** Comparação de textos usada pelas proteções da IA e pelo aprendizado. */
const fold = (text) =>
    String(text || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f\u200B-\u200D\uFEFF]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();

function bigrams(text) {
    const map = new Map();
    for (let i = 0; i < text.length - 1; i++) {
        const pair = text.slice(i, i + 2);
        map.set(pair, (map.get(pair) || 0) + 1);
    }
    return map;
}

/** Coeficiente de Dice sobre pares de letras: 1 é idêntico, 0 não tem nada em comum. */
function similarity(a, b) {
    const x = fold(a);
    const y = fold(b);
    if (x === y) return x ? 1 : 0;
    if (x.length < 2 || y.length < 2) return 0;
    const right = bigrams(y);
    let shared = 0;
    for (const [pair, count] of bigrams(x)) shared += Math.min(count, right.get(pair) || 0);
    return (2 * shared) / (x.length + y.length - 2);
}

const digits = (text) => (text.match(/\d+/g) || []).join(' ');
const negated = (text) => /\b(nao|nem|nunca|jamais)\b/.test(text);

/** Quase igual e sem informação nova: mudar um preço, um horário ou um "não" conta como informação. */
function isRepetition(a, b) {
    const x = fold(a);
    const y = fold(b);
    if (x && x === y) return true;
    return similarity(x, y) >= 0.9 && digits(x) === digits(y) && negated(x) === negated(y);
}

module.exports = { fold, similarity, isRepetition };
