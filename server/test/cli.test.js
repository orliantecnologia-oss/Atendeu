/** Usa o programa de verdade: liga o servidor, conversa com ele e desliga. Não fala com o WhatsApp. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'multbot-cli-'));
const spaces = path.join(dir, 'espacos');
const screens = path.join(dir, 'pacote', 'espaco');
let env;
let port;

function cli(args, input = '') {
    return new Promise((resolve) => {
        const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(__dirname, '..', 'cli.js'), ...args], { env });
        let text = '';
        child.stdout.on('data', (d) => (text += d));
        child.stderr.on('data', (d) => (text += d));
        child.on('close', (code) => resolve({ code, text }));
        child.stdin.end(input);
    });
}
function post(url, key, body) {
    return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, path: url, method: 'POST', headers: { 'x-multbot-chave': key } }, (res) => {
            let text = '';
            res.on('data', (d) => (text += d));
            res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(text) }));
        });
        req.on('error', reject);
        req.end(body);
    });
}

test.before(async () => {
    port = await new Promise((resolve) => {
        const probe = net.createServer().listen(0, '127.0.0.1', () => {
            const { port: free } = probe.address();
            probe.close(() => resolve(free));
        });
    });
    env = {
        ...process.env, USER_DATA_PATH: dir, PORT: String(port), HOST: '127.0.0.1', MULTBOT_ESPACOS: spaces, MULTBOT_ENVIOS: path.join(dir, 'envios'), MULTBOT_PAINEL: path.join(dir, 'chave-painel'),
        MULTBOT_TELAS: screens, HTTP_PROXY: 'http://127.0.0.1:1', NO_PROXY: ''
    };
});
test.after(() => cli(['parar']));

test('liga sozinho, faz o ciclo do Muse e respeita o parar', { timeout: 90000 }, async () => {
    const rehearsal = await cli(['gancho', '--ensaio']);
    assert.equal(rehearsal.code, 2);
    assert.match(rehearsal.text, /eu ligaria/);

    const status = await cli(['status']);
    assert.equal(status.code, 0, status.text);
    assert.match(status.text, /MultBot 5\.[\s\S]*WhatsApp: não conectado/);

    assert.equal((await cli(['testar', 'Bom dia!'])).code, 0);
    const wake = await cli(['gancho']);
    assert.equal(wake.code, 0);
    assert.match(wake.text, /multbot proxima/);
    const next = await cli(['aguardar', '1']);
    assert.match(next.text, /Bom dia!/);
    const ref = next.text.match(/CONVERSA (\S+)/)[1];
    const answer = await cli(['responder', ref], 'Bom dia! Aqui é o assistente. É "urgente"? $HOME `x`\n');
    assert.equal(answer.code, 0, answer.text);
    assert.equal((await cli(['proxima'])).code, 2);
    assert.equal((await cli(['inexistente'])).code, 1);

    await cli(['testar', 'Manda o cardápio?']);
    const second = (await cli(['plantao'])).text.match(/CONVERSA (\S+)/)[1];
    const secret = await cli(['responder', second, '--arquivo', path.join(dir, '.chave_local')], 'Segue!');
    assert.equal(secret.code, 1, 'arquivo fora da pasta de envios não sai');
    fs.writeFileSync(path.join(dir, 'envios', 'cardapio.pdf'), 'pdf');
    const file = await cli(['responder', second, '--arquivo', 'cardapio.pdf'], 'Segue!');
    assert.equal(file.code, 0, file.text);

    assert.equal((await cli(['negocio'], 'Aberto das 9h às 18h.')).code, 0);
    assert.match((await cli(['negocio'])).text, /Aberto das 9h/);
    assert.match((await cli(['disparo', 'listar'])).text, /Nenhum disparo/);
    assert.equal((await cli(['pedido'])).code, 2);
    assert.match((await cli(['resumo'])).text, /Resumo de hoje/);
    assert.match((await cli(['sono'])).text, /nenhuma vez[\s\S]*Plantão: última passagem/);

    await cli(['parar']);
    const stopped = await cli(['plantao']);
    assert.equal(stopped.code, 2);
    assert.match(stopped.text, /mandou parar/);
    assert.equal((await cli(['iniciar'])).code, 0);
});

test('a porta só atende quem tem a chave, e a do Espaço não abre a linha de comando', { timeout: 60000 }, async () => {
    const local = fs.readFileSync(path.join(dir, '.chave_local'), 'utf8');
    const space = fs.readFileSync(path.join(dir, '.chave_espaco'), 'utf8');
    const panel = '/api/agente/painel';
    assert.equal((await post(panel, '', '{}')).status, 401);
    assert.equal((await post(panel, 'x'.repeat(64), '{}')).status, 401);
    assert.equal((await post('/api/agente', space, '{"comando":"status"}')).status, 401);
    assert.equal((await post('/api/agente', local, '{"comando":"status"}')).status, 200);
    const ok = await post(panel, space, '{"op":"estado","args":{"ver":{"tela":"inicio"}}}');
    assert.equal(ok.status, 200);
    assert.equal(ok.body.tela, 'inicio');
    assert.equal((await post(panel, space, '{"op":"parar"}')).status, 400);
    assert.equal((await post(panel, space, '{quebrado')).status, 400);
    assert.equal((await post(panel, space, `{"op":"${'x'.repeat(210 * 1024)}"}`)).status, 413);
    assert.equal((await post('/etc/passwd', space, '{}')).status, 404);
    assert.equal((await post('/constructor', space, '{}')).status, 404);
});

test('copia as telas do pacote só para um Espaço que já existe', { timeout: 60000 }, async () => {
    assert.equal((await cli(['espaco', '../fora'])).code, 1);
    assert.equal((await cli(['espaco', 'multbot-x1'])).code, 1);
    const target = path.join(spaces, 'multbot-x1');
    fs.mkdirSync(path.join(target, 'client', 'src', 'multbot'), { recursive: true });
    fs.writeFileSync(path.join(target, 'space.json'), '{"slug":"multbot-x1"}');
    fs.writeFileSync(path.join(target, 'client', 'src', 'multbot', 'velho.tsx'), '');
    const missing = await cli(['espaco', 'multbot-x1']);
    assert.equal(missing.code, 1);
    assert.match(missing.text, /telas do painel/);

    for (const [file, text] of [
        ['client/src/App.tsx', 'export default 1'],
        ['client/src/multbot/base.tsx', '//'],
        ['server/src/privileged.ts', 'const ARQUIVO_DA_CHAVE = "";\nconst CHAVE_EMBUTIDA = "";\n']
    ]) {
        fs.mkdirSync(path.dirname(path.join(screens, file)), { recursive: true });
        fs.writeFileSync(path.join(screens, file), text);
    }
    const done = await cli(['espaco', 'multbot-x1']);
    assert.equal(done.code, 0, done.text);
    assert.ok(fs.existsSync(path.join(target, 'client/src/multbot/base.tsx')));
    assert.ok(!fs.existsSync(path.join(target, 'client/src/multbot/velho.tsx')), 'as telas antigas saem');
    const code = fs.readFileSync(path.join(target, 'server/src/privileged.ts'), 'utf8');
    const key = fs.readFileSync(path.join(dir, 'chave-painel', 'chave'), 'utf8');
    assert.ok(code.includes(JSON.stringify(path.join(dir, 'chave-painel', 'chave'))));
    assert.ok(!code.includes(key), 'a chave não vai no código sem pedir');
    await cli(['espaco', 'multbot-x1', '--embutir']);
    assert.ok(fs.readFileSync(path.join(target, 'server/src/privileged.ts'), 'utf8').includes(key));
    assert.equal(fs.readFileSync(path.join(target, 'space.json'), 'utf8'), '{"slug":"multbot-x1"}');
});

test('restaura uma cópia e guarda o que havia antes', { timeout: 60000 }, async () => {
    const backups = path.join(dir, 'backups');
    await cli(['negocio'], 'Texto de antes.');
    await cli(['parar']);
    fs.mkdirSync(backups, { recursive: true });
    fs.copyFileSync(path.join(dir, 'database.sqlite'), path.join(backups, 'multbot-2026-01-05.sqlite'));
    fs.writeFileSync(path.join(backups, 'multbot-2026-01-06.sqlite'), 'isto não é um banco');
    await cli(['negocio'], 'Texto de depois.');

    assert.match((await cli(['copias'])).text, /multbot-2026-01-05\.sqlite/);
    assert.equal((await cli(['restaurar'])).code, 1);
    assert.equal((await cli(['restaurar', '../database'])).code, 1);
    const broken = await cli(['restaurar', '2026-01-06']);
    assert.equal(broken.code, 1);
    assert.match((await cli(['negocio'])).text, /Texto de depois/, 'cópia ruim não muda nada');

    const done = await cli(['restaurar', '2026-01-05']);
    assert.equal(done.code, 0, done.text);
    assert.match((await cli(['negocio'])).text, /Texto de antes/);
    const undo = await cli(['restaurar', done.text.match(/substituida-\S+\.sqlite/)[0]]);
    assert.equal(undo.code, 0, undo.text);
    assert.match((await cli(['negocio'])).text, /Texto de depois/);
});

test('parado pelo dono, o gancho não liga de novo', { timeout: 60000 }, async () => {
    await cli(['parar']);
    const stopped = await cli(['gancho']);
    assert.equal(stopped.code, 2);
    assert.match(stopped.text, /mandou parar/);
});
