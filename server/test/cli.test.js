/** Usa o programa de verdade: liga o servidor, conversa com ele e desliga. Não fala com o WhatsApp. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'multbot-cli-'));
const spaces = path.join(dir, 'espacos');
let env;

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

test.before(async () => {
    const port = await new Promise((resolve) => {
        const probe = net.createServer().listen(0, '127.0.0.1', () => {
            const { port: free } = probe.address();
            probe.close(() => resolve(free));
        });
    });
    env = { ...process.env, USER_DATA_PATH: dir, PORT: String(port), HOST: '127.0.0.1', MULTBOT_ESPACOS: spaces, HTTP_PROXY: 'http://127.0.0.1:1', NO_PROXY: '' };
});
test.after(() => cli(['parar']));

test('liga sozinho, faz o ciclo do Muse e respeita o parar', { timeout: 90000 }, async () => {
    const rehearsal = await cli(['gancho', '--ensaio']);
    assert.equal(rehearsal.code, 2);
    assert.match(rehearsal.text, /eu ligaria/);

    const status = await cli(['status']);
    assert.equal(status.code, 0, status.text);
    assert.match(status.text, /WhatsApp: não conectado/);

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

    await cli(['parar']);
    const stopped = await cli(['gancho']);
    assert.equal(stopped.code, 2);
    assert.match(stopped.text, /mandou parar/);
});

test('copia o painel só para um Espaço que já existe', async () => {
    assert.equal((await cli(['espaco', '../fora'])).code, 1);
    assert.equal((await cli(['espaco', 'multbot-x1'])).code, 1);
    const target = path.join(spaces, 'multbot-x1');
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(target, 'space.json'), '{"slug":"multbot-x1"}');
    const done = await cli(['espaco', 'multbot-x1']);
    assert.equal(done.code, 0, done.text);
    assert.ok(fs.existsSync(path.join(target, 'client/src/Painel.tsx')));
    assert.equal(fs.readFileSync(path.join(target, 'space.json'), 'utf8'), '{"slug":"multbot-x1"}');
});
