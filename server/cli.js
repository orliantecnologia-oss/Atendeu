/** Linha de comando `multbot`: liga o servidor quando preciso e repassa o comando a ele. */
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

/** Tarefas agendadas e ganchos nem sempre herdam o proxy e os certificados da máquina: completo pelo arquivo do sistema. */
function systemEnvironment() {
    const env = {};
    try {
        for (const line of fs.readFileSync('/etc/environment', 'utf8').split('\n')) {
            const m = line.match(/^\s*(?:export\s+)?((?:https?|all|no)_proxy|NODE_EXTRA_CA_CERTS|SSL_CERT_FILE)\s*=\s*"?([^"\n]*)"?\s*$/i);
            if (m) env[m[1]] = m[2];
        }
    } catch { /* fora do Linux não existe */ }
    const bundle = '/etc/ssl/certs/ca-certificates.crt';
    const merged = { ...env, ...process.env, NODE_USE_ENV_PROXY: '1' };
    if (!merged.NODE_EXTRA_CA_CERTS && fs.existsSync(bundle)) merged.NODE_EXTRA_CA_CERTS = bundle;
    return merged;
}

const { DATA_DIR, PORT, LOCAL_KEY, SPACE_KEY } = require('./config');

const LOG = path.join(DATA_DIR, 'multbot.log');
const STOPPED = path.join(DATA_DIR, 'parado'); // o dono mandou parar: o gancho não religa
const STARTS = path.join(DATA_DIR, 'partidas.json');
const NEEDS_INPUT = ['responder', 'enviar', 'persona', 'negocio', 'vozes', 'pedido', 'disparo'];
// Destes, o texto da entrada é opcional: sem ele, o comando mostra em vez de gravar.
const OPTIONAL_INPUT = ['persona', 'negocio', 'vozes', 'pedido', 'disparo'];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function request(body, timeout = 120000) {
    const data = JSON.stringify(body);
    return new Promise((resolve, reject) => {
        const req = http.request(
            {
                host: '127.0.0.1', port: PORT, path: '/api/agente', method: 'POST', timeout,
                agent: new http.Agent(), // próprio: nunca passa pelo proxy da máquina
                headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), 'x-multbot-chave': LOCAL_KEY }
            },
            (res) => {
                let text = '';
                res.setEncoding('utf8');
                res.on('data', (chunk) => (text += chunk));
                res.on('end', () => {
                    let json = null;
                    try { json = JSON.parse(text); } catch { /* outro programa na porta */ }
                    if (res.statusCode === 200 && json) return resolve(json);
                    if (res.statusCode === 503) return reject(Object.assign(new Error('iniciando'), { starting: true }));
                    reject(Object.assign(new Error(`A porta ${PORT} respondeu, mas não é este Atendeu (${res.statusCode}).`), { foreign: true }));
                });
            }
        );
        req.on('timeout', () => req.destroy(new Error('O Atendeu demorou demais para responder.')));
        req.on('error', reject);
        req.end(data);
    });
}

const isDown = (err) => err.code === 'ECONNREFUSED';

async function state() {
    try {
        await request({ comando: 'ajuda' }, 5000);
        return 'up';
    } catch (err) {
        if (err.foreign) throw err;
        return err.starting ? 'starting' : isDown(err) ? 'down' : 'stuck';
    }
}

/** Freia o liga e cai: no máximo cinco partidas a cada dez minutos. */
function allowStart() {
    let starts = [];
    try { starts = JSON.parse(fs.readFileSync(STARTS, 'utf8')); } catch { /* primeira vez */ }
    starts = starts.filter((at) => Date.now() - at < 600000);
    if (starts.length >= 5) return false;
    fs.writeFileSync(STARTS, JSON.stringify([...starts, Date.now()]));
    return true;
}

async function ensureRunning({ supervised = false } = {}) {
    let now = await state();
    if (now === 'up') return;
    if (now === 'stuck') throw new Error('O Atendeu está aberto, mas não responde. Veja: multbot log');
    if (now === 'down') {
        if (supervised && !allowStart()) throw new Error('O Atendeu caiu várias vezes seguidas. Veja: multbot log');
        if (fs.existsSync(LOG) && fs.statSync(LOG).size > 5e6) fs.renameSync(LOG, `${LOG}.1`);
        const out = fs.openSync(LOG, 'a', 0o600);
        const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(__dirname, 'index.js')], {
            cwd: __dirname, detached: true, windowsHide: true, stdio: ['ignore', out, out], env: { NODE_ENV: 'production', ...systemEnvironment() }
        });
        child.unref();
    }
    for (let i = 0; i < 120; i++) {
        await sleep(250);
        now = await state();
        if (now === 'up') return;
    }
    throw new Error('O Atendeu não iniciou. Veja: multbot log');
}

/** optional: com arquivos, o texto é dispensável, e nem todo terminal fecha a entrada. Não espero para sempre. */
async function readInput({ optional = false } = {}) {
    if (process.stdin.isTTY) return '';
    process.stdin.setEncoding('utf8');
    return new Promise((resolve, reject) => {
        let text = '';
        const finish = () => {
            clearTimeout(timer);
            process.stdin.pause();
            process.stdin.unref?.();
            resolve(text);
        };
        const timer = optional ? setTimeout(() => !text && finish(), 3000) : null;
        process.stdin.on('data', (chunk) => (text += chunk));
        process.stdin.on('end', finish);
        process.stdin.on('error', reject);
    });
}

/** Separa --voz e --arquivo do resto. O caminho vale a partir de onde o comando foi dado ou da pasta de envios. */
function splitFiles(args) {
    const rest = [];
    const files = [];
    for (let i = 0; i < args.length; i++) {
        const m = args[i].match(/^--(voz|arquivo)(?:=(.+))?$/);
        if (!m) {
            rest.push(args[i]);
            continue;
        }
        const file = m[2] || args[++i];
        if (!file) throw new Error(`Faltou o arquivo depois de ${args[i - 1]}.`);
        files.push({ voice: m[1] === 'voz', file: fs.existsSync(file) ? path.resolve(file) : file });
    }
    return { rest, files };
}

function writeSpaceKey() {
    const file = path.join(process.env.MULTBOT_PAINEL || path.join(os.homedir(), 'workspace', 'multbot-painel'), 'chave');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, SPACE_KEY);
    fs.chmodSync(file, 0o644);
    return file;
}

/** A pasta com as telas. Vem no pacote do produto, e o instalador a deixa ao lado do programa ou em ~/workspace. */
function panelSource(given) {
    const places = [given, process.env.MULTBOT_TELAS, path.join(__dirname, '..', 'espaco'), path.join(os.homedir(), 'workspace', 'multbot-painel', 'espaco')];
    const found = places.filter(Boolean).find((dir) => fs.existsSync(path.join(dir, 'client', 'src', 'App.tsx')));
    if (!found) throw new Error('Não achei as telas do painel. Elas vêm na pasta "espaco" do pacote: multbot espaco <slug> <caminho da pasta espaco>');
    return path.resolve(found);
}

/**
 * Põe as telas dentro de um Espaço em branco criado pelo Muse. O resto do Espaço (dependências, identificação,
 * banco) continua sendo o que a plataforma gerou: assim uma versão nova dela não quebra o painel.
 */
function installSpace(slug, { source: given, embed = false } = {}) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(slug || '')) throw new Error('Informe o código (slug) do Espaço que você criou: multbot espaco <slug>');
    const target = path.join(process.env.MULTBOT_ESPACOS || path.join(os.homedir(), 'workspace', 'ts-spaces'), slug);
    if (!fs.existsSync(path.join(target, 'space.json'))) {
        throw new Error(`Não achei um Espaço em ${target}. Crie antes um Espaço web TypeScript (fullstack) chamado Atendeu e use o slug que a plataforma devolver.`);
    }
    const source = panelSource(given);
    const files = fs
        .readdirSync(source, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => path.relative(source, path.join(entry.parentPath, entry.name)))
        .sort();
    // As telas de uma versão anterior sairiam misturadas com as novas.
    fs.rmSync(path.join(target, 'client', 'src', 'multbot'), { recursive: true, force: true });
    for (const file of files) {
        fs.mkdirSync(path.dirname(path.join(target, file)), { recursive: true });
        fs.copyFileSync(path.join(source, file), path.join(target, file));
    }
    // O Espaço pode rodar isolado, sem ver pastas ocultas: a chave dele, que só abre o painel, fica à vista em workspace.
    const keyFile = writeSpaceKey();
    const privileged = path.join(target, 'server/src/privileged.ts');
    const code = fs.readFileSync(privileged, 'utf8');
    const filled = code
        .replace('const ARQUIVO_DA_CHAVE = ""', () => `const ARQUIVO_DA_CHAVE = ${JSON.stringify(keyFile)}`)
        .replace('const CHAVE_EMBUTIDA = ""', () => `const CHAVE_EMBUTIDA = ${JSON.stringify(embed ? SPACE_KEY : '')}`);
    fs.writeFileSync(privileged, filled);
    const missing = ['client/src/main.tsx', 'client/index.html', 'package.json'].filter((f) => !fs.existsSync(path.join(target, f)));
    return [
        `Painel copiado para ${target} (${files.length} arquivos).`,
        ...(missing.length ? [`ATENÇÃO: faltam no Espaço, e o modelo da plataforma costuma trazê-los: ${missing.join(', ')}`] : []),
        ...(embed ? ['A chave foi junto no código do servidor: mantenha este Espaço privado e não o duplique para outras pessoas.'] : []),
        'Agora compile e publique pelo fluxo normal de Espaços (planejar, compilar, auditar, enviar), sem mudar esses arquivos.'
    ].join('\n');
}

const BACKUPS = path.join(DATA_DIR, 'backups');
const DATABASE = path.join(DATA_DIR, 'database.sqlite');

function listBackups() {
    if (!fs.existsSync(BACKUPS)) return [];
    return fs
        .readdirSync(BACKUPS)
        .filter((f) => f.endsWith('.sqlite'))
        .map((name) => ({ name, ...((s) => ({ size: s.size, at: s.mtimeMs }))(fs.statSync(path.join(BACKUPS, name))) }))
        .sort((a, b) => b.at - a.at);
}

async function shutDown() {
    if ((await state()) !== 'down') await request({ comando: 'parar' });
    for (let i = 0; i < 60; i++) {
        if ((await state()) === 'down') return;
        await sleep(250);
    }
    throw new Error('O Atendeu não parou. Veja: multbot log');
}

/** Volta o banco para uma cópia. O que existe agora vira outra cópia antes: dá para desfazer. */
async function restore(wanted) {
    const all = listBackups();
    if (!wanted) throw new Error('Diga qual: multbot restaurar AAAA-MM-DD. Para ver as cópias: multbot copias');
    const found = all.find((b) => b.name === wanted) || all.find((b) => b.name === `multbot-${wanted}.sqlite`);
    if (!found) throw new Error(`Não achei a cópia "${wanted}". Existem: ${all.map((b) => b.name).join(', ') || 'nenhuma'}`);
    const chosen = path.join(BACKUPS, found.name);
    const { DatabaseSync } = require('node:sqlite');
    const probe = new DatabaseSync(chosen, { readOnly: true });
    try {
        if (probe.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw new Error('com defeito');
        probe.prepare('SELECT COUNT(*) FROM leads').get();
    } catch (err) {
        throw new Error(`Esta cópia não serve (${err.message}). Nada foi mudado.`);
    } finally {
        probe.close();
    }

    fs.writeFileSync(STOPPED, ''); // enquanto troco, o gancho não religa
    await shutDown();
    const incoming = `${DATABASE}.nova`;
    fs.copyFileSync(chosen, incoming);
    let kept = null;
    if (fs.existsSync(DATABASE)) {
        kept = `substituida-${new Date().toISOString().slice(0, 23).replace(/[T:.]/g, '-')}.sqlite`;
        const current = new DatabaseSync(DATABASE);
        try {
            current.prepare('VACUUM INTO ?').run(path.join(BACKUPS, kept));
        } finally {
            current.close();
        }
    }
    for (const end of ['-wal', '-shm']) fs.rmSync(DATABASE + end, { force: true });
    fs.renameSync(incoming, DATABASE);
    fs.rmSync(STOPPED, { force: true });
    await ensureRunning();
    return `Pronto: o Atendeu voltou para a cópia ${found.name}. A conexão do WhatsApp continua a mesma.${kept ? `\nO que havia antes ficou guardado em ${kept}. Para desfazer: multbot restaurar ${kept}` : ''}`;
}

async function main([name = 'ajuda', ...args]) {
    const command = name.toLowerCase();
    if (command === 'log') {
        const lines = fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trimEnd().split('\n').slice(-60) : ['(vazio)'];
        return { codigo: 0, texto: lines.join('\n') };
    }
    if (command === 'espaco' || command === 'espaço') {
        const [slug, source] = args.filter((a) => !a.startsWith('--'));
        return { codigo: 0, texto: installSpace(slug, { source, embed: args.includes('--embutir') }) };
    }

    if (command === 'copias' || command === 'cópias') {
        const lines = listBackups().map((b) => `${b.name}  ${new Date(b.at).toLocaleString('pt-BR')}  ${Math.max(1, Math.round(b.size / 1024))} KB`);
        return lines.length ? { codigo: 0, texto: lines.join('\n') } : { codigo: 2, texto: 'Nenhuma cópia ainda. O Atendeu faz uma por dia.' };
    }
    if (command === 'restaurar') return { codigo: 0, texto: await restore(args[0]) };

    if (command === 'parar' || command === 'reiniciar') {
        if (command === 'parar') fs.writeFileSync(STOPPED, '');
        if ((await state()) !== 'down') await request({ comando: 'parar' });
        for (let i = 0; i < 60 && (await state()) !== 'down'; i++) await sleep(250);
        if (command === 'parar') return { codigo: 0, texto: 'Atendeu parado. Para voltar: multbot iniciar' };
    }

    const supervised = command === 'gancho' || command === 'plantao'; // rodam sozinhos: respeitam o "parar" do dono
    if (supervised && fs.existsSync(STOPPED)) return { codigo: 2, texto: 'O dono mandou parar.' };
    if (!supervised) fs.rmSync(STOPPED, { force: true });
    if (supervised && args[0] === '--ensaio' && (await state()) === 'down') return { codigo: 2, texto: 'Ensaio: eu ligaria o Atendeu.' };
    await ensureRunning({ supervised });
    if (command === 'iniciar' || command === 'reiniciar') return request({ comando: 'status' });

    if (command === 'aguardar' || command === 'plantao') {
        const duty = command === 'plantao';
        if (duty) await request({ comando: 'plantao', args: ['inicio'] });
        const until = Date.now() + Math.min(Math.max(Number(args[0]) || 2, 1), 30) * 60000;
        for (;;) {
            const result = await request({ comando: 'proxima', args: Date.now() > until ? [] : ['--aguardando'] });
            if (result.codigo !== 2) return result;
            if (Date.now() > until) return duty ? request({ comando: 'plantao', args: ['fim'] }) : result;
            await sleep(1000);
        }
    }
    // Só estes disparos leem a entrada; os outros não devem esperar por ela.
    const reads = NEEDS_INPUT.includes(command) && !(command === 'vozes' && args.length) && !(command === 'disparo' && !['mensagens', 'criar'].includes(args[0]));
    if (!reads) return request({ comando: command, args });
    const { rest, files } = splitFiles(args);
    // Converter e enviar um vídeo pode demorar.
    return request({ comando: command, args: rest, arquivos: files, entrada: await readInput({ optional: files.length > 0 || OPTIONAL_INPUT.includes(command) }) }, 600000);
}

if (require.main === module) {
    main(process.argv.slice(2)).then(
        ({ codigo, texto }) => {
            process.exitCode = codigo;
            console.log(texto);
        },
        (err) => {
            process.exitCode = 1;
            console.error(err.message);
        }
    );
}

module.exports = { main, installSpace };
