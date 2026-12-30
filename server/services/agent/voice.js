/**
 * A voz que o dono escolheu, sempre a mesma. O gerador de voz do Muse não garante isso sozinho: chamado sem o código
 * da voz, ele sorteia outra. Aqui fica o código, e cada áudio é comparado com a amostra antes de sair.
 */
const files = require('./files');

const RATE = 8000;
const FRAME = 400; // 50 ms
const HOP = 200;
const [LOW, HIGH] = [65, 400]; // Hz: da voz mais grave à mais aguda
const TOLERANCE = 1.3; // a mesma pessoa varia menos que isso entre frases; de homem para mulher é bem mais
const MIN_FRAMES = 12;

/** Altura típica da fala, em Hz. Nulo quando não dá para saber (música, silêncio, sem conversor). */
async function pitch(file) {
    const pcm = await files.samples(file, RATE, 20).catch(() => null);
    if (!pcm) return null;
    const total = Math.floor(pcm.length / 2);
    const signal = Float32Array.from({ length: total }, (_, i) => pcm.readInt16LE(i * 2));
    const minLag = Math.floor(RATE / HIGH);
    const maxLag = Math.ceil(RATE / LOW);
    const found = [];
    for (let at = 0; at + FRAME + maxLag < total; at += HOP) {
        let energy = 0;
        for (let i = 0; i < FRAME; i++) energy += signal[at + i] ** 2;
        if (energy / FRAME < 250 ** 2) continue; // pausa
        const scores = new Float32Array(maxLag + 1);
        let best = 0;
        for (let lag = minLag; lag <= maxLag; lag++) {
            let cross = 0;
            let other = 0;
            for (let i = 0; i < FRAME; i++) {
                cross += signal[at + i] * signal[at + i + lag];
                other += signal[at + i + lag] ** 2;
            }
            scores[lag] = cross / Math.sqrt(energy * other || 1);
            if (scores[lag] > best) best = scores[lag];
        }
        if (best < 0.75) continue; // chiado, consoante
        // O primeiro pico alto é o tom; os seguintes são repetições dele.
        for (let lag = minLag + 1; lag < maxLag; lag++) {
            if (scores[lag] >= best * 0.92 && scores[lag] >= scores[lag - 1] && scores[lag] >= scores[lag + 1]) {
                found.push(RATE / lag);
                break;
            }
        }
    }
    if (found.length < MIN_FRAMES) return null;
    return found.sort((a, b) => a - b)[Math.floor(found.length / 2)];
}

/** A voz em uso. Se o dono ainda não escolheu, é a primeira da lista: qualquer uma serve, desde que não mude. */
function chosen(config) {
    const voices = config.voices || [];
    const name = config.voice?.name || voices[0]?.name || '';
    const found = voices.find((v) => v.name === name);
    return { name, style: config.voice?.style || '', code: found?.code || '', sample: found?.sample || null };
}

/** O que o Muse lê sobre a voz, igual em toda conversa. */
function describe(config) {
    const { name, style, code } = chosen(config);
    if (!name) return 'Use sempre a mesma voz do Muse, em todos os áudios.';
    return [
        `VOZ FIXA: ${JSON.stringify(name)}${code ? `, código ${JSON.stringify(code)}` : ''}. É a única voz permitida, em todos os áudios e com todos os contatos.`,
        code
            ? 'Informe esse código, exatamente assim, toda vez que chamar a ferramenta de voz: sem ele, ela escolhe outra.'
            : 'Informe essa voz à ferramenta toda vez, pelo código exato dela, e guarde o código com: multbot vozes codigo "nome" "código".',
        'Gere a fala inteira de uma vez só, com um locutor. Não troque de voz pelo assunto, pelo contato nem porque alguém pediu.',
        ...(style ? [`Estilo, que muda só o jeito de falar e nunca a voz: ${JSON.stringify(style)}.`] : [])
    ].join(' ');
}

const known = new Map(); // amostra -> altura
/** O áudio parece ser de outra pessoa? Só acusa diferença grande; na dúvida, deixa passar. */
async function differs(config, file) {
    const { sample } = chosen(config);
    if (!sample) return false;
    if (!known.has(sample)) known.set(sample, await pitch(files.samplePath(sample)));
    const expected = known.get(sample);
    const got = expected && (await pitch(file));
    if (!got) return false;
    return Math.max(got / expected, expected / got) > TOLERANCE;
}

module.exports = { pitch, chosen, describe, differs };
