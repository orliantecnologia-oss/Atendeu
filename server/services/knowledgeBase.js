const fs = require('fs');
const path = require('path');
const { PDFParse } = require('pdf-parse');
const { DATA_DIR } = require('../config');

const BASE_DIR = path.join(DATA_DIR, 'storage', 'knowledge');
const CHUNK_SIZE = 700;
const MAX_CONTEXT = 4000;
const MAX_CHUNKS = 6;
const TAUGHT = 'Respostas ensinadas.md';
const STOPWORDS = new Set(
    'a o as os um uma de do da dos das em no na nos nas por para pra com sem que e ou se ao aos eu voce voces ele ela isso esse essa este esta qual quais como quando onde quanto tem ter ser sao foi meu minha seu sua me te oi ola bom boa dia tarde noite'.split(' ')
);

const normalize = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Reduz plurais simples para "horários" encontrar "horário". */
const tokenize = (text) =>
    (normalize(text).match(/[a-z0-9]+/g) || [])
        .filter((w) => w.length > 1 && !STOPWORDS.has(w))
        .map((w) => (w.length > 4 ? w.replace(/(oe|ae)s$/, 'ao').replace(/s$/, '') : w));

function chunkText(text) {
    const chunks = [];
    let current = '';
    for (const block of text.replace(/\r/g, '').split(/\n{2,}|\n(?=[-•*\d])/)) {
        for (let piece = block.trim(); piece; piece = piece.slice(CHUNK_SIZE)) {
            const part = piece.slice(0, CHUNK_SIZE);
            if (current && current.length + part.length > CHUNK_SIZE) {
                chunks.push(current);
                current = '';
            }
            current += (current ? '\n' : '') + part;
        }
    }
    if (current) chunks.push(current);
    return chunks;
}

/** Classificação BM25: termos raros pesam mais e trechos longos não levam vantagem. */
function rank(chunks, query) {
    const terms = [...new Set(tokenize(query))];
    if (!terms.length || !chunks.length) return [];
    const avgLength = chunks.reduce((sum, c) => sum + c.length, 0) / chunks.length || 1;
    const idf = new Map(
        terms.map((t) => {
            const df = chunks.filter((c) => c.tf.has(t)).length;
            return [t, Math.log(1 + (chunks.length - df + 0.5) / (df + 0.5))];
        })
    );
    return chunks
        .map((chunk) => {
            const score = terms.reduce((sum, t) => {
                const tf = chunk.tf.get(t) || 0;
                return sum + (idf.get(t) * tf * 2.2) / (tf + 1.2 * (0.25 + (0.75 * chunk.length) / avgLength));
            }, 0);
            return { chunk, score };
        })
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score);
}

class KnowledgeBaseService {
    constructor() {
        this.index = new Map(); // sessionId -> trechos; refeito quando os documentos mudam
    }

    getSessionDir(sessionId) {
        if (!/^[\w-]+$/.test(sessionId)) throw new Error('Sessão inválida.');
        const dir = path.join(BASE_DIR, sessionId);
        fs.mkdirSync(dir, { recursive: true });
        return dir;
    }

    /** Impede nomes como "../../arquivo" de saírem da pasta da sessão. */
    resolveFile(sessionId, filename) {
        const name = path.basename(String(filename).replace(/\\/g, '/'));
        if (!name || name === '.' || name === '..') throw new Error('Nome de arquivo inválido.');
        return { name, file: path.join(this.getSessionDir(sessionId), name) };
    }

    async addDocument(sessionId, upload) {
        // O multer entrega o nome em latin1; sem isso "preços.pdf" vira "preÃ§os.pdf".
        const { name, file } = this.resolveFile(sessionId, Buffer.from(upload.originalname, 'latin1').toString('utf8'));
        if (name === TAUGHT) throw Object.assign(new Error('Este nome é reservado. Renomeie o arquivo.'), { status: 400 });
        let text;
        if (upload.mimetype === 'application/pdf' || /\.pdf$/i.test(name)) {
            const parser = new PDFParse({ data: upload.buffer });
            try {
                text = (await parser.getText()).text;
            } finally {
                await parser.destroy();
            }
        } else if (/\.(txt|md|csv|json)$/i.test(name) || upload.mimetype.startsWith('text/')) {
            text = upload.buffer.toString('utf8');
        } else {
            throw Object.assign(new Error('Formato não suportado. Envie PDF, TXT, MD, CSV ou JSON.'), { status: 400 });
        }
        if (!text.trim()) {
            throw Object.assign(new Error('Nenhum texto encontrado no arquivo. PDFs digitalizados precisam de OCR.'), { status: 400 });
        }
        fs.writeFileSync(file, upload.buffer);
        fs.writeFileSync(`${file}.txt`, text);
        this.index.delete(sessionId);
        return { success: true, filename: name, size: upload.size };
    }

    /** O original é todo arquivo que tem uma versão extraída "<nome>.txt" ao lado. */
    listOriginals(sessionId) {
        const files = new Set(fs.readdirSync(this.getSessionDir(sessionId)));
        return [...files].filter((f) => files.has(`${f}.txt`));
    }

    getDocuments(sessionId) {
        const dir = this.getSessionDir(sessionId);
        return this.listOriginals(sessionId).map((name) => {
            const stats = fs.statSync(path.join(dir, name));
            return { name, size: stats.size, date: stats.mtime };
        });
    }

    deleteDocument(sessionId, filename) {
        const { file } = this.resolveFile(sessionId, filename);
        fs.rmSync(file, { force: true });
        fs.rmSync(`${file}.txt`, { force: true });
        this.index.delete(sessionId);
    }

    /** Reescreve o documento com as respostas que a equipe ensinou. */
    setTaught(sessionId, entries) {
        const file = path.join(this.getSessionDir(sessionId), TAUGHT);
        if (entries.length) {
            const text = entries.map((e) => `Pergunta: ${e.question}\nResposta: ${e.answer.replace(/\n{2,}/g, '\n')}`).join('\n\n');
            fs.writeFileSync(file, text);
            fs.writeFileSync(`${file}.txt`, text);
        } else {
            fs.rmSync(file, { force: true });
            fs.rmSync(`${file}.txt`, { force: true });
        }
        this.index.delete(sessionId);
    }

    getChunks(sessionId) {
        let chunks = this.index.get(sessionId);
        if (!chunks) {
            const dir = this.getSessionDir(sessionId);
            chunks = this.listOriginals(sessionId).flatMap((source) =>
                chunkText(fs.readFileSync(path.join(dir, `${source}.txt`), 'utf8')).map((text) => {
                    const tokens = tokenize(`${text} ${source}`);
                    const tf = new Map();
                    for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1);
                    return { source, text, tf, length: tokens.length };
                })
            );
            this.index.set(sessionId, chunks);
        }
        return chunks;
    }

    getRelevantContext(sessionId, query) {
        let context = '';
        for (const { chunk } of rank(this.getChunks(sessionId), query).slice(0, MAX_CHUNKS)) {
            const entry = `[${chunk.source}]\n${chunk.text}\n\n`;
            if (context.length + entry.length > MAX_CONTEXT) break;
            context += entry;
        }
        return context.trim();
    }
}

module.exports = new KnowledgeBaseService();
module.exports.TAUGHT = TAUGHT;
