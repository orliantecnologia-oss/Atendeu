/**
 * Conferência da resposta do Muse antes de ela chegar ao contato.
 * Funções puras: quem chama decide o que fazer com cada problema.
 */
const { fold, isRepetition } = require('../../utils/text');

const INTERNALS = /\[\[|COMANDOS \(invis|BASE DE CONHECIMENTO \(|ETAPAS DO FUNIL|SOBRE O NEGÓCIO \(|SEQUÊNCIAS:\n|\{CURRENT_DATE\}|\bprompt d[eo] sistema\b|\bsystem prompt\b/i;
// "Vou confirmar seu pedido" é rotina; "vou confirmar se aceitamos" é uma pergunta sem resposta.
const UNKNOWN =
    /\b(vou|vamos|irei|preciso)\s+(confirmar|verificar|checar|consultar|conferir)\b(?!\s+(?:(?:o|a|os|as|seu|sua|seus|suas|esse|este|esta|essa)\s+)?(?:pedido|agendamento|hor[áa]rio|agenda|reserva|endere[çc]o|dados|pagamento|compra|carrinho|consulta))|\bn[ãa]o\s+(tenho|encontrei|possuo)\s+(essa|esta|a)\s+informa|\bn[ãa]o\s+sei\s+(te\s+)?(informar|dizer)\b/i;
const FILLER = /\b(algo mais|mais algum\w*|(?:te|lhe|voc[êe]) ajudar|ajudar (?:em|com) (?:algo|mais)|[àa] disposi[çc][ãa]o|qualquer (?:coisa|d[úu]vida)|estou aqui|[ée] s[óo] chamar)\b/i;

// --- PREÇOS ---
const NUMBER = String.raw`\d[\d.,]*`;
const SCALE = String.raw`(?:\s*(mil|milh[ãa]o|milh[õo]es)\b)?`;
const MONEY = new RegExp(String.raw`R\$\s*(${NUMBER})${SCALE}|(${NUMBER})${SCALE}\s*(?:de\s+)?reais\b`, 'gi');
const NOT_PRICE_UNIT = /^[ \t]*(?:h\b|hs\b|hrs?\b|%|:|\/\d|min|hora|dia|m[êe]s|mes|ano|semana|unidade|pessoa|vez|km|kg|quilo|g\b|gr\b|grama|ml\b|l\b|litro|m\b|m²|metro|cm\b|x\b|º|ª)/i;

function parseMoney(raw) {
    const text = raw.replace(/[.,]+$/, '');
    if (text.includes(',')) return Number(text.replace(/\./g, '').replace(',', '.'));
    return Number(/\.\d{1,2}$/.test(text) ? text : text.replace(/\./g, ''));
}

// Endereço, telefone e documento também têm número.
const NOT_PRICE_LABEL = /\b(salas?|lojas?|n[ºo°.]|n[úu]mero|cep|tel\w*|whats\w*|km|bloco|ap|apto|casa|andar|cnpj|cpf|lote|quadra|op[çc][ãa]o)\s*$/i;

const scaled = (raw, scale) => parseMoney(raw) * (!scale ? 1 : /^mil$/i.test(scale) ? 1000 : 1000000);

const findMoney = (text) =>
    [...text.matchAll(MONEY)]
        .map((m) => ({ value: m[1] ? scaled(m[1], m[2]) : scaled(m[3], m[4]), before: text.slice(0, m.index), after: text.slice(m.index + m[0].length) }))
        .filter((m) => m.value > 0);

const moneyIn = (text) => findMoney(text).map((m) => m.value);

/**
 * Números sem "R$" no material da empresa. Em formato de lista de preços ("Corte: 35", "por 97,00") valem como preço;
 * os demais só confirmam um valor idêntico, senão uma lista numerada (1, 2, 3...) autorizaria qualquer preço.
 */
function numbersIn(text) {
    const prices = [];
    const others = [];
    for (const m of text.replace(MONEY, ' ').matchAll(/(?<![\d/:.,])\d+(?:[.,]\d+)*/g)) {
        const source = m.input;
        const before = source.slice(0, m.index);
        const after = source.slice(m.index + m[0].length);
        // "19 lojas" é quantidade; "35 o corte" e "35 cada" são preço.
        const next = after.match(/^[ \t]+([a-zà-ú]+)/i)?.[1];
        const quantity = next && !/^(o|a|os|as|cada|à|no|na|com|por|e|ou|em|de|para|pra|at[ée]|mais|menos|fixo|mil|milh[ãa]o|milh[õo]es)$/i.test(next);
        if (quantity || NOT_PRICE_UNIT.test(after) || (/(?:^|\n)\s*$/.test(before) && /^\s*[.)-]?\s/.test(after))) continue;
        const scale = after.match(/^[ \t]*(mil|milh[ãa]o|milh[õo]es)\b/i)?.[1];
        if (!scale && NOT_PRICE_LABEL.test(before)) continue;
        const value = scaled(m[0], scale);
        if (!(value > 0)) continue;
        // "Corte: 35", "por 35" e "Banho P 45" são tabela de preço.
        const priced =
            /,\d{2}$/.test(m[0]) ||
            /(?:[:=–-]|\b(?:por|custa|valor|pre[çc]o|apenas|s[óo]|partir de))\s*$/i.test(before) ||
            (/[a-zà-ú)]\s+$/i.test(before) && !/(?<![\wÀ-ú])(rua|av\w*|dias?|at[ée]|de|com|s[ãa]o|h[áa]|em|nos?|nas?|os|as|e|ou)\s+$/i.test(before));
        (priced ? prices : others).push(value);
    }
    return { prices, others };
}

const same = (a, b, tolerance = 0.011) => Math.abs(a - b) <= tolerance;
const NUMBER_WORDS = {
    dois: 2, duas: 2, par: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9, dez: 10, onze: 11, doze: 12, duzia: 12, quinze: 15, vinte: 20, trinta: 30, cinquenta: 50, cem: 100
};

/** Quantidades citadas na conversa: "50 convites", "duas pizzas", "3,5 m²", "300 g", "meio quilo". */
function quantitiesIn(text) {
    // "faz por 25?" é proposta de preço, não quantidade.
    const plain = text.replace(MONEY, ' ').replace(/\b(?:por|era|foi|pago|custa)\s+\d[\d.,]*(?!\s*[a-zà-ú\d])/gi, ' ');
    const found = [1];
    for (const word of fold(plain).match(/[a-z]+/g) || []) if (Object.hasOwn(NUMBER_WORDS, word)) found.push(NUMBER_WORDS[word]);
    if (/\bmeia d[úu]zia\b/i.test(plain)) found.push(6);
    for (const m of plain.matchAll(/(\d+(?:[.,]\d+)?)\s*(kg|quilos?|g|gr|gramas?|ml|l|litros?|m²|m2|m|metros?|h|horas?|x)?(?![\w])/gi)) {
        const value = Number(m[1].replace(',', '.'));
        if (/^(g|gr|gramas?|ml)$/i.test(m[2] || '')) found.push(value / 1000, value / 100);
        else if (m[2] || Number.isInteger(value)) found.push(value);
    }
    if (/\b(mei[oa]|metade)\b/i.test(plain)) found.push(0.5, 1.5, 2.5);
    return [...new Set(found)].filter((v) => v > 0 && v <= 100000);
}

/** O valor é uma soma de itens, nas quantidades citadas, e de taxas ou subtotais (uma vez cada)? */
function isSum(target, units, quantities, once) {
    const goal = Math.round(target * 100);
    let sums = new Set([0]);
    for (const [value, counts] of [...units.map((u) => [u, quantities]), ...once.map((u) => [u, [1]])]) {
        const next = new Set(sums);
        for (const n of counts) {
            const cents = Math.round(value * n * 100);
            if (cents > 0) for (const s of sums) if (s + cents <= goal + 1) next.add(s + cents);
        }
        sums = next;
        if (sums.size > 20000) break;
    }
    return sums.has(goal) || sums.has(goal - 1) || sums.has(goal + 1);
}

/** Produtos citados pelo nome, mesmo em parte ("coca" para "Coca-Cola 2L") ou no plural. */
function mentionedProducts(products, conversation) {
    const words = new Set((fold(conversation).match(/[a-z0-9]{3,}/g) || []).map((w) => w.replace(/s$/, '')));
    return products.filter((p) => (fold(p.name).match(/[a-z]{3,}/g) || []).some((w) => words.has(w.replace(/s$/, ''))));
}

// Situações em que o valor citado não é uma oferta: troco, o que falta pagar, ou a recusa do valor que o cliente propôs.
const CHANGE = /\b(troco|restante|restam?|faltam?|saldo|diferen[çc]a)\b[^.!?\n]{0,40}$/i;
const REFUSED = /\bn[ãa]o\s+(?:[^\s.,!?]+\s+){0,2}(?:consigo|conseguimos|posso|podemos|d[áa]|tenho|temos|fa[çz]o|fazemos|aceit\w+|trabalh\w+|sai|custa|[ée]|chega\w*|ser[áa])(?![\wÀ-ú])[^.!?\n]{0,50}$/i;
const THEIR_MONEY = /(?:^|[.!?\n,;]\s*)com\s+(?:os\s+|seus\s+|esses\s+)?$|\b(or[çc]amento|nota|c[ée]dula|dinheiro|comprovante|pagamento|pix|transfer\w+|dep[óo]sito|sinal|entrada)\b[^.!?\n]{0,25}$/i;
const FREE_DELIVERY = /\b(frete|entrega)\s+(?:[ée]\s+|sai\s+|fica\s+)?(gr[aá]tis|gratuit[ao])/i;
const COMPANY_FREE_DELIVERY =
    /\b(frete|entregas?|delivery)\b[^.!?\n]{0,40}(gr[aá]tis|gratuit|sem (custo|taxa)|por nossa conta)|(gr[aá]tis|gratuit\w*|sem (custo|taxa)|n[ãa]o cobramos)\b[^.!?\n]{0,40}\b(frete|entrega|delivery)/i;

/**
 * Preços e concessões que o Muse citou sem respaldo no catálogo, na base ou no que a empresa já disse.
 * sources: textos da empresa; products: catálogo; extra: valores do pedido aberto; said: o que o cliente escreveu,
 * que ajuda a entender quantidades mas nunca autoriza um preço.
 */
function unbackedOffers(text, { sources = [], products = [], extra = [], said = '' }) {
    const company = sources.join('\n');
    const { prices: listed, others } = numbersIn(company);
    const companyMoney = moneyIn(company);
    const valid = (values) => [...new Set(values.map(Number))].filter((v) => v > 0);
    const prices = valid([...products.map((p) => p.price), ...extra, ...companyMoney, ...listed]);
    const percents = [...new Set([...company.matchAll(/(\d{1,2})\s*%/g)].map((m) => Number(m[1]) / 100))];
    const discounts = [0, ...percents];
    const shares = /\b(entrada|sinal|reserva|adiantamento|multa|comiss[ãa]o)\b/i.test(text) ? percents : []; // "entrada de 20%"
    const quantities = quantitiesIn(`${text}\n${said}`);
    const installments = /\d+\s*x\b|\bparcel|\bvezes\b/i.test(text);

    const isPrice = (v) =>
        others.includes(v) ||
        prices.some((k) => shares.some((p) => same(v, k * p))) ||
        prices.some((k) =>
            discounts.some((d) => {
                const price = k * (1 - d);
                return quantities.some((q) => same(v, price * q) || (installments && quantities.some((n) => same(v * n, price * q, 0.01 * n + 0.001))));
            })
        );

    const mentions = findMoney(text);
    const backed = mentions.map((m) => m.value).filter(isPrice);
    const cited = mentionedProducts(products, `${said}\n${text}`).map((p) => Number(p.price)).slice(0, 12);
    const isTotal = (v) =>
        isSum(v, [], [], backed.slice(0, 12)) ||
        ((cited.length > 1 || /\b(total|tudo|juntos?|soma|fica|ficam|ficou|deu|d[áa]|s[ãa]o|valor|entrega|pedido|carrinho)(?![\wÀ-ú])/i.test(text)) &&
            isSum(v, valid(cited), quantities.filter((q) => q <= 50), valid([...extra, ...companyMoney, ...listed]).slice(0, 12)));
    const proposed = [...said.matchAll(/(\d[\d.,]*)(?:\s*(mil|milh[ãa]o|milh[õo]es)\b)?/gi)].map((m) => scaled(m[1], m[2]));
    const isTheirs = ({ value, before, after }) =>
        CHANGE.test(before) || /^\s*(?:de|do)\s+troco\b/i.test(after) || (proposed.some((p) => same(p, value)) && (REFUSED.test(before) || THEIR_MONEY.test(before)));

    const problems = mentions
        .filter((m) => !isPrice(m.value) && !isTotal(m.value) && !isTheirs(m))
        .map((m) => `o valor R$ ${m.value.toFixed(2).replace('.', ',')}`);

    const denied = (index) => /\b(n[ãa]o|sem|nenhum)(?![\wÀ-ú])[^.!?\n]{0,60}$/i.test(text.slice(0, index));
    for (const m of text.matchAll(/(\d{1,3})\s*%\s*(?:de\s+)?(?:desconto|off)\b|desconto de\s*(\d{1,3})\s*%/gi)) {
        const percent = m[1] || m[2];
        if (!denied(m.index) && !new RegExp(`(?<!\\d)${percent}\\s*%`).test(company)) problems.push(`o desconto de ${percent}%`);
    }
    const free = text.match(FREE_DELIVERY);
    if (free && !denied(free.index) && !COMPANY_FREE_DELIVERY.test(company)) problems.push('entrega grátis');
    return [...new Set(problems)];
}

const leaksInternals = (text) => INTERNALS.test(text);
const admitsUnknown = (text) => UNKNOWN.test(text);

/** Apaga códigos internos ("ID: 3f2a...") que o cliente não deveria ver. */
function stripIds(text, ids = []) {
    let clean = text.replace(/\s*[([]\s*ID:?\s*[\w-]{4,}\s*[)\]]/gi, '');
    for (const id of ids) if (id && id.length >= 6) clean = clean.replaceAll(id, '');
    return clean.replace(/\bID:\s*(?=[|,.\n]|$)/gi, '');
}

/**
 * Tira o que se repete dentro da resposta e as frases de efeito já ditas ("Posso ajudar em algo mais?").
 * Informação repetida fica: quem pergunta o endereço de novo precisa da resposta de novo.
 */
function dropRepeated(paragraphs, previous = []) {
    const kept = [];
    for (const p of paragraphs) if (!kept.some((k) => isRepetition(p, k))) kept.push(p);
    const fresh = kept.filter((p) => !(p.length <= 160 && FILLER.test(p) && previous.some((q) => isRepetition(p, q))));
    return fresh.length ? fresh : kept;
}

/**
 * O outro lado é um robô? Exige dois sinais estruturais diferentes nas mensagens recebidas:
 * menu numerado, texto idêntico três vezes, ou o mesmo molde três vezes. Um sinal só pode ser um cliente.
 */
function looksLikeRobot(received) {
    const texts = received.map(fold);
    const isMenu = (raw) =>
        (raw.match(/(?:^|\n)\s*\*?\d{1,2}\*?\s*[-.)–:]\s*\S/g) || []).length >= 3 ||
        /\b(digite|tecle|responda com)\s+(?:o n[uú]mero\s+)?\*?\d/i.test(raw);
    const menu = received.some(isMenu);
    const repetition = texts.some((t) => t.length >= 12 && texts.filter((o) => o === t).length >= 3);
    const distinct = [...new Set(texts)].filter((t) => t.length >= 24);
    const start = (t) => t.split(' ').slice(0, 4).join(' ');
    const mold = distinct.some(
        (t) => distinct.filter((o) => start(o) === start(t) && Math.abs(o.length - t.length) <= t.length * 0.2).length >= 3
    );
    return [menu, repetition, mold].filter(Boolean).length >= 2;
}

module.exports = { moneyIn, unbackedOffers, leaksInternals, admitsUnknown, stripIds, dropRepeated, looksLikeRobot };
