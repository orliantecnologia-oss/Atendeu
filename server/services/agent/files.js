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

const convert = (args, output) =>
    new Promise((resolve, reject) => {
        execFile(ffmpegPath(), ['-nostdin', '-y', '-loglevel', 'error', ...args, output], { timeout: 180000, windowsHide: true }, (err, _, stderr) =>
            err ? reject(new Error(stderr?.trim().slice(0, 300) || err.message)) : resolve(output)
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
            return { ...item, file, mimetype: 'audio/ogg; codecs=opus' };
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
    if (item.kind === 'voice') return { audio: source, mimetype: item.mimetype, ptt: true };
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
            .sort()
            .slice(0, 60);
    } catch {
        return [];
    }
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
const sampleUrl = (name) => `data:audio/mpeg;base64,${fs.readFileSync(path.join(VOICES, path.basename(name))).toString('base64')}`;
function pruneSamples(keep) {
    if (!fs.existsSync(VOICES)) return;
    for (const name of fs.readdirSync(VOICES)) if (!keep.includes(name)) fs.rmSync(path.join(VOICES, name), { force: true });
}

module.exports = { OUTBOX, LIBRARY, ensureFolders, collect, payload, describe, canCaption, library, saveSample, sampleUrl, pruneSamples };
