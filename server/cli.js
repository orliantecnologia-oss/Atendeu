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

const { DATA_DIR, PORT, LOCAL_KEY } = require('./config');

const LOG = path.join(DATA_DIR, 'multbot.log');
const STOPPED = path.join(DATA_DIR, 'parado'); // o dono mandou parar: o gancho não religa
const STARTS = path.join(DATA_DIR, 'partidas.json');
const NEEDS_INPUT = ['responder', 'enviar', 'persona'];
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
                    reject(Object.assign(new Error(`A porta ${PORT} respondeu, mas não é este MultBot (${res.statusCode}).`), { foreign: true }));
                });
            }
        );
        req.on('timeout', () => req.destroy(new Error('O MultBot demorou demais para responder.')));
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
    if (now === 'stuck') throw new Error('O MultBot está aberto, mas não responde. Veja: multbot log');
    if (now === 'down') {
        if (supervised && !allowStart()) throw new Error('O MultBot caiu várias vezes seguidas. Veja: multbot log');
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
    throw new Error('O MultBot não iniciou. Veja: multbot log');
}

async function readInput() {
    if (process.stdin.isTTY) return '';
    let text = '';
    process.stdin.setEncoding('utf8');
    for await (const chunk of process.stdin) text += chunk;
    return text;
}

/**
 * Põe os arquivos do painel dentro de um Espaço em branco criado pelo Muse. O resto do Espaço (dependências, identificação,
 * banco) continua sendo o que a plataforma gerou: assim uma versão nova dela não quebra o painel.
 */
function installSpace(slug) {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(slug || '')) throw new Error('Informe o código (slug) do Espaço que você criou: multbot espaco <slug>');
    const target = path.join(process.env.MULTBOT_ESPACOS || path.join(os.homedir(), 'workspace', 'ts-spaces'), slug);
    if (!fs.existsSync(path.join(target, 'space.json'))) {
        throw new Error(`Não achei um Espaço em ${target}. Crie antes um Espaço web TypeScript (fullstack) chamado MultBot e use o slug que a plataforma devolver.`);
    }
    const source = path.join(__dirname, '..', 'espaco');
    const files = ['client/src/App.tsx', 'client/src/Painel.tsx', 'client/src/painel.css', 'server/src/actions.ts', 'server/src/privileged.ts'];
    for (const file of files) {
        fs.mkdirSync(path.dirname(path.join(target, file)), { recursive: true });
        fs.copyFileSync(path.join(source, file), path.join(target, file));
    }
    const missing = ['client/src/main.tsx', 'client/index.html', 'package.json'].filter((f) => !fs.existsSync(path.join(target, f)));
    return [
        `Painel copiado para ${target}:`,
        ...files.map((f) => `  ${f}`),
        ...(missing.length ? [`ATENÇÃO: faltam no Espaço, e o modelo da plataforma costuma trazê-los: ${missing.join(', ')}`] : []),
        'Agora compile e publique pelo fluxo normal de Espaços (planejar, compilar, auditar, enviar), sem mudar esses arquivos.'
    ].join('\n');
}

async function main([name = 'ajuda', ...args]) {
    const command = name.toLowerCase();
    if (command === 'log') {
        const lines = fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trimEnd().split('\n').slice(-60) : ['(vazio)'];
        return { codigo: 0, texto: lines.join('\n') };
    }
    if (command === 'espaco' || command === 'espaço') return { codigo: 0, texto: installSpace(args[0]) };

    if (command === 'parar' || command === 'reiniciar') {
        if (command === 'parar') fs.writeFileSync(STOPPED, '');
        if ((await state()) !== 'down') await request({ comando: 'parar' });
        for (let i = 0; i < 60 && (await state()) !== 'down'; i++) await sleep(250);
        if (command === 'parar') return { codigo: 0, texto: 'MultBot parado. Para voltar: multbot iniciar' };
    }

    const supervised = command === 'gancho';
    if (supervised && fs.existsSync(STOPPED)) return { codigo: 2, texto: 'O dono mandou parar.' };
    if (!supervised) fs.rmSync(STOPPED, { force: true });
    if (supervised && args[0] === '--ensaio' && (await state()) === 'down') return { codigo: 2, texto: 'Ensaio: eu ligaria o MultBot.' };
    await ensureRunning({ supervised });
    if (command === 'iniciar' || command === 'reiniciar') return request({ comando: 'status' });

    if (command === 'aguardar') {
        const until = Date.now() + Math.min(Math.max(Number(args[0]) || 5, 1), 30) * 60000;
        for (;;) {
            const result = await request({ comando: 'proxima' });
            if (result.codigo !== 2 || Date.now() > until) return result;
            await sleep(2000);
        }
    }
    return request({ comando: command, args, entrada: NEEDS_INPUT.includes(command) ? await readInput() : '' });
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
