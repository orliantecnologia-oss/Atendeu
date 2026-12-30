/** Arquivos que o Muse manda pelo WhatsApp: áudio de voz, imagem, vídeo e documento. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { DATA_DIR } = require('../../config');
const { localDate } = require('../../utils/dates');

// Só sai o que estiver nesta pasta: se um contato convencer o agente a "mandar aquele arquivo", ele não alcança o resto da máquina.
const OUTBOX = path.resolve(process.env.MULTBOT_ENVIOS || path.join(os.homedir(), 'workspace', 'multbot-envios'));
const LIBRARY = path.join(OUTBOX, 'biblioteca'); // arquivos que o dono deixa sempre à mão
const VOICES = path.join(DATA_DIR, 'vozes');
const MB = 1024 * 1024;
const LIMIT = { image: 16 * MB, video: 64 * MB, audio: 16 * MB, document: 100 * MB };
const MAX_FILES = 10;
const MAX_UPLOAD = 8 * MB; // o que sobe pelo painel, em partes
const WAVE_BARS = 64;

const TYPES = {
    '.jpg': ['image', 'image/jpeg'], '.jpeg': ['image', 'image/jpeg'], '.png': ['image', 'image/png'], '.webp': ['image', 'image/webp'],
    '.mp4': ['video', 'video/mp4'], '.mov': ['video', 'video/quicktime'], '.webm': ['video', 'video/webm'], '.mkv': ['video', 'video/x-matroska'], '.gif': ['video', 'image/gif'],
    '.ogg': ['audio', 'audio/ogg; codecs=opus'], '.opus': ['audio', 'audio/ogg; codecs=opus'], '.mp3': ['audio', 'audio/mpeg'],
    '.m4a': ['audio', 'audio/mp4'], '.aac': ['audio', 'audio/aac'], '.wav': ['audio', 'audio/wav'], '.flac': ['audio', 'audio/flac'],
    '.pdf': ['document', 'application/pdf'], '.txt': ['document', 'text/plain'], '.csv': ['document', 'text/csv'], '.zip': ['document', 'application/zip'],
    '.docx': ['document', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    '.xlsx': ['document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    '.pptx': ['document', 'application/vnd.openxmlformats-officedocument.presentationml.presentation']
};
const LABEL = { voice: 'Áudio', audio: 'Áudio', image: 'Imagem', video: 'Vídeo', document: 'Arquivo' };
const fail = (message) => Object.assign(new Error(message), { status: 400 });

function ensureFolders() {
    try {
        fs.mkdirSync(LIBRARY, { recursive: true });
    } catch (err) {
        console.error('[Arquivos] Pasta de envios:', err.message);
    }
}

/** Confere o caminho e devolve o arquivo real. Atalhos que levam para fora da pasta são recusados. */
function check(given, { voice = false } = {}) {
    const wanted = path.isAbsolute(given) ? given : path.join(OUTBOX, given);
    let real;
    try {
        real = fs.realpathSync(wanted);
    } catch {
        throw fail(`Não achei o arquivo ${path.basename(given)}. Coloque-o em ${OUTBOX}.`);
    }
    const relative = path.relative(fs.realpathSync(OUTBOX), real);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || relative.split(path.sep).some((p) => p.startsWith('.'))) {
        throw fail(`Só posso enviar arquivos da pasta ${OUTBOX}. Copie para lá apenas o que o contato pode receber.`);
    }
    const stat = fs.statSync(real);
    if (!stat.isFile() || !stat.size) throw fail(`${path.basename(real)} está vazio ou não é um arquivo.`);
    const [kind, mimetype] = TYPES[path.extname(real).toLowerCase()] || ['document', 'application/octet-stream'];
    if (voice && kind !== 'audio') throw fail('A voz precisa ser um arquivo de áudio (ogg, mp3, m4a ou wav).');
    if (stat.size > LIMIT[kind]) throw fail(`${path.basename(real)} é grande demais: o limite é ${LIMIT[kind] / MB} MB.`);
    return { file: real, name: path.basename(real), kind: voice ? 'voice' : kind, mimetype };
}

function ffmpegPath() {
    if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
    try {
        const file = require.resolve('@ffmpeg-installer/linux-x64/ffmpeg');
        fs.chmodSync(file, 0o755); // a instalação sem scripts pode deixá-lo sem permissão de execução
        return file;
    } catch {
        return 'ffmpeg';
    }
}

/** Há um conversor de áudio nesta máquina? O painel avisa quando não há. */
let hasConverter = null;
function converter() {
    if (hasConverter === null) {
        hasConverter = false;
        execFile(ffmpegPath(), ['-version'], { timeout: 10000, windowsHide: true }, (err) => (hasConverter = !err));
    }
    return hasConverter;
}

const convert = (args, output) =>
    new Promise((resolve, reject) => {
        execFile(ffmpegPath(), ['-nostdin', '-y', '-loglevel', 'error', ...args, output], { timeout: 180000, windowsHide: true }, (err, _, stderr) =>
            err ? reject(new Error(stderr?.trim().slice(0, 300) || err.message)) : resolve(output)
        );
    });

/** O som cru do começo de um áudio (mono, 16 bits), para comparar vozes. */
const samples = (file, rate, seconds) =>
    new Promise((resolve, reject) => {
        execFile(
            ffmpegPath(),
            ['-nostdin', '-loglevel', 'error', '-i', file, '-vn', '-t', String(seconds), '-af', 'lowpass=f=900', '-ac', '1', '-ar', String(rate), '-f', 's16le', '-'],
            { encoding: 'buffer', maxBuffer: 16 * MB, timeout: 30000, windowsHide: true },
            (err, pcm) => (err ? reject(err) : resolve(pcm))
        );
    });

/** Duração e desenho da onda de um áudio, como o WhatsApp mostra numa nota de voz. */
const measure = (file) =>
    new Promise((resolve) => {
        const rate = 1000;
        execFile(
            ffmpegPath(),
            ['-nostdin', '-loglevel', 'error', '-i', file, '-vn', '-ac', '1', '-ar', String(rate), '-f', 's8', '-'],
            { encoding: 'buffer', maxBuffer: 16 * MB, timeout: 60000, windowsHide: true },
            (err, pcm) => {
                if (err || !pcm?.length) return resolve({});
                const step = pcm.length / WAVE_BARS;
                const peaks = Array.from({ length: WAVE_BARS }, (_, i) => {
                    let sum = 0;
                    const from = Math.floor(i * step);
                    const to = Math.max(from + 1, Math.floor((i + 1) * step));
                    for (let n = from; n < to && n < pcm.length; n++) sum += Math.abs(pcm.readInt8(n));
                    return sum / (to - from);
                });
                const top = Math.max(...peaks, 1);
                resolve({ seconds: Math.max(1, Math.round(pcm.length / rate)), waveform: Buffer.from(peaks.map((p) => Math.round((p / top) * 99))).toString('base64') });
            }
        );
    });

/** Guarda uma cópia já no formato que o WhatsApp toca. O original pode mudar enquanto o dono decide se aprova. */
async function prepare(item) {
    const dir = path.join(DATA_DIR, 'midia', localDate());
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const target = (ext) => path.join(dir, `envio-${crypto.randomUUID()}${ext}`);
    const ext = path.extname(item.file).toLowerCase();
    try {
        if (item.kind === 'voice') {
            const file = await convert(['-i', item.file, '-vn', '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '32k', '-application', 'voip'], target('.ogg'));
            return { ...item, file, mimetype: 'audio/ogg; codecs=opus', ...(await measure(file)) };
        }
        if (item.kind === 'audio' && ['.wav', '.flac'].includes(ext)) {
            return { ...item, file: await convert(['-i', item.file, '-vn', '-b:a', '128k'], target('.mp3')), mimetype: 'audio/mpeg' };
        }
        if (item.kind === 'video' && ext !== '.mp4') {
            const file = await convert(
                ['-i', item.file, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-preset', 'veryfast', '-c:a', 'aac', '-movflags', '+faststart'],
                target('.mp4')
            );
            return { ...item, file, mimetype: 'video/mp4', gif: ext === '.gif' };
        }
    } catch (err) {
        console.error('[Arquivos] Conversão:', err.message);
        // Sem conversor, o arquivo ainda chega: a voz vira um áudio comum e o vídeo, um documento.
        if (item.kind === 'voice' && ['.wav', '.flac'].includes(ext)) throw fail('Não consegui converter este áudio. Gere em ogg, mp3 ou m4a.');
        if (item.kind === 'voice') item = { ...item, kind: 'audio' };
        else item = { ...item, kind: 'document' };
    }
    const file = target(ext);
    fs.copyFileSync(item.file, file);
    return { ...item, file };
}

/** requests: [{ file, voice }] */
async function collect(requests = []) {
    if (!requests.length) return [];
    if (requests.length > MAX_FILES) throw fail(`No máximo ${MAX_FILES} arquivos por resposta.`);
    ensureFolders();
    const checked = requests.map((r) => check(String(r.file || ''), { voice: !!r.voice }));
    if (checked.filter((i) => i.kind === 'voice').length > 1) throw fail('Mande um áudio de voz por resposta.');
    const ready = [];
    for (const item of checked) ready.push(await prepare(item));
    return ready;
}

/** O conteúdo que o Baileys envia. */
function payload(item, caption) {
    const source = { url: item.file };
    const text = caption ? { caption } : {};
    if (item.kind === 'voice') {
        const wave = item.waveform ? { waveform: Uint8Array.from(Buffer.from(item.waveform, 'base64')) } : {};
        return { audio: source, mimetype: item.mimetype, ptt: true, ...(item.seconds ? { seconds: item.seconds } : {}), ...wave };
    }
    if (item.kind === 'audio') return { audio: source, mimetype: item.mimetype };
    if (item.kind === 'image') return { image: source, mimetype: item.mimetype, ...text };
    if (item.kind === 'video') return { video: source, mimetype: item.mimetype, ...(item.gif ? { gifPlayback: true } : {}), ...text };
    return { document: source, mimetype: item.mimetype, fileName: item.name, ...text };
}

const describe = (item, text) => `[${LABEL[item.kind]}] ${text || item.name}`;
const canCaption = (item) => ['image', 'video', 'document'].includes(item.kind);

function library() {
    try {
        return fs
            .readdirSync(LIBRARY, { withFileTypes: true })
            .filter((f) => f.isFile() && !f.name.startsWith('.'))
            .map((f) => f.name)
            .sort((a, b) => a.localeCompare(b, 'pt-BR'))
            .slice(0, 100);
    } catch {
        return [];
    }
}

/**
 * Um arquivo do computador do dono. Vem em partes, porque o Espaço limita o tamanho de cada pedido.
 * Devolve o caminho dentro da pasta de envios quando a última parte chega.
 */
function receive({ envio, nome, parte, partes, dados, destino }) {
    const ext = path.extname(String(nome || '')).toLowerCase();
    if (!TYPES[ext]) throw fail(`Este tipo de arquivo não é aceito. Use ${Object.keys(TYPES).join(', ')}.`);
    if (!/^[0-9a-f-]{36}$/.test(envio || '') || !Number.isInteger(parte) || !Number.isInteger(partes) || parte < 0 || parte >= partes) throw fail('Envio inválido.');
    ensureFolders();
    const temporary = path.join(DATA_DIR, `envio-${envio}.parte`);
    if (parte === 0) fs.writeFileSync(temporary, '', { mode: 0o600 });
    if (!fs.existsSync(temporary)) throw fail('O envio foi interrompido. Comece de novo.');
    fs.appendFileSync(temporary, Buffer.from(String(dados || ''), 'base64'));
    if (fs.statSync(temporary).size > MAX_UPLOAD) {
        fs.rmSync(temporary);
        throw fail(`O arquivo passa de ${MAX_UPLOAD / MB} MB.`);
    }
    if (parte < partes - 1) return null;
    const folder = destino === 'biblioteca' ? 'biblioteca' : 'painel';
    fs.mkdirSync(path.join(OUTBOX, folder), { recursive: true });
    const base = path.basename(nome, path.extname(nome)).normalize('NFC').replace(/[^\p{L}\p{N} _-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'arquivo';
    // Na biblioteca o nome é do dono e um arquivo novo troca o antigo; nos envios avulsos, cada um é único.
    const name = folder === 'biblioteca' ? `${base}${ext}` : `${base}-${envio.slice(0, 6)}${ext}`;
    fs.copyFileSync(temporary, path.join(OUTBOX, folder, name));
    fs.rmSync(temporary);
    return `${folder}/${name}`;
}

function removeFromLibrary(name) {
    fs.rmSync(path.join(LIBRARY, path.basename(String(name || ''))), { force: true });
}

/** Sobras de envios interrompidos e arquivos avulsos já mandados. */
function clean(now = Date.now()) {
    const old = (file, days) => now - fs.statSync(file).mtimeMs > days * 86400000;
    for (const name of fs.readdirSync(DATA_DIR)) {
        if (/^envio-[0-9a-f-]{36}\.parte$/.test(name) && old(path.join(DATA_DIR, name), 1)) fs.rmSync(path.join(DATA_DIR, name), { force: true });
    }
    const loose = path.join(OUTBOX, 'painel');
    if (fs.existsSync(loose)) for (const name of fs.readdirSync(loose)) if (old(path.join(loose, name), 90)) fs.rmSync(path.join(loose, name), { force: true });
}

/** Amostra de uma voz, pequena o bastante para tocar no painel. */
async function saveSample(given) {
    const source = check(given, { voice: true });
    fs.mkdirSync(VOICES, { recursive: true, mode: 0o700 });
    const file = path.join(VOICES, `${crypto.randomUUID()}.mp3`);
    return convert(['-i', source.file, '-vn', '-t', '12', '-ac', '1', '-b:a', '48k'], file).then(
        () => path.basename(file),
        (err) => {
            console.error('[Vozes] Amostra:', err.message);
            return null;
        }
    );
}
const samplePath = (name) => path.join(VOICES, path.basename(name));
const sampleUrl = (name) => `data:audio/mpeg;base64,${fs.readFileSync(samplePath(name)).toString('base64')}`;
function pruneSamples(keep) {
    if (!fs.existsSync(VOICES)) return;
    for (const name of fs.readdirSync(VOICES)) if (!keep.includes(name)) fs.rmSync(path.join(VOICES, name), { force: true });
}

module.exports = {
    OUTBOX, LIBRARY, TYPES, ensureFolders, check, prepare, collect, payload, describe, canCaption, library, receive, removeFromLibrary, clean, converter, saveSample, samplePath, samples, sampleUrl, pruneSamples
};
