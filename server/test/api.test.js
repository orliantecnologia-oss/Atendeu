const { db } = require('./helpers');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { randomUUID } = require('crypto');
const { io: connect } = require('socket.io-client');
const { createApp } = require('../index');
const { JWT_SECRET, LOCAL_KEY, SPACE_KEY } = require('../config');
const { signToken } = require('../middleware/tenant');
const owner = require('../services/owner');

let base;
let ctx;
const users = {};

async function addUser(key, email) {
    const company = randomUUID();
    const id = randomUUID();
    await db.run("INSERT INTO companies (id, plan_id, status, created_at) VALUES (?, 'x', 'active', ?)", [company, Date.now()]);
    await db.run("INSERT INTO users (id, company_id, name, email, password_hash) VALUES (?, ?, ?, ?, 'x')", [id, company, key, email]);
    users[key] = { id, company, token: signToken({ id, password_hash: 'x' }) };
}

async function call(user, method, path, body, headers = {}) {
    const res = await fetch(base + path, {
        method,
        headers: { ...(user ? { Authorization: `Bearer ${users[user].token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
        body: body && JSON.stringify(body)
    });
    const text = await res.text();
    let json = text;
    try { json = JSON.parse(text); } catch { /* texto */ }
    return { status: res.status, body: json };
}

before(async () => {
    await db.ready;
    ctx = createApp();
    await new Promise((r) => ctx.server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${ctx.server.address().port}`;
    await addUser('ana', 'ana@test.local');
    await addUser('beto', 'beto@test.local');
    ctx.state.ready = true;
    await owner.ensureOwner();
    assert.equal((await call('ana', 'POST', '/api/sessions', { id: 'sessao_ana' })).status, 201);
});
after(async () => {
    ctx.io.close();
    ctx.sessionManager.stopAll();
    await db.close();
});

test('exige login e recusa o segredo antigo', async () => {
    assert.equal((await call(null, 'GET', '/api/sessions')).status, 401);
    for (const [claims, secret] of [[{ userId: users.ana.id }, 'multbot_super_secret_key_2026'], [{ userId: users.ana.id }, JWT_SECRET]]) {
        const forged = jwt.sign(claims, secret);
        assert.equal((await call(null, 'GET', '/api/sessions', null, { Authorization: `Bearer ${forged}` })).status, 401);
    }
});

test('uma empresa não acessa nada da outra', async () => {
    const product = (await call('ana', 'POST', '/api/sessao_ana/catalog/products', { name: 'X', price: 10 })).body;
    const seq = (await call('ana', 'POST', '/api/sessions/sessao_ana/followup/sequences', { name: 'S' })).body;
    const appt = (await call('ana', 'POST', '/api/scheduling/appointments', { start_time: Date.now() + 1e7, end_time: Date.now() + 2e7, sessionId: 'outra' }, { 'x-session-id': 'sessao_ana' })).body;
    assert.equal(appt.session_id, 'sessao_ana');
    await call('beto', 'POST', '/api/sessions', { id: 'sessao_beto' });

    assert.deepEqual((await call('beto', 'GET', '/api/sessions')).body.map((s) => s.id), ['sessao_beto']);
    const attempts = [
        ['GET', '/api/sessions/sessao_ana/leads'], ['DELETE', '/api/sessions/sessao_ana'],
        ['POST', '/api/sessions/sessao_ana/config', { active: true }],
        ['GET', '/api/sessao_ana/catalog/products'],
        ['PUT', `/api/sessao_beto/catalog/products/${product.id}`, { price: 1 }],
        ['DELETE', `/api/sessions/sessao_beto/followup/sequences/${seq.id}`],
        ['DELETE', `/api/appointments/${appt.id}`],
        ['GET', `/api/quick-replies?sessionId=sessao_ana`]
    ];
    for (const [method, path, body] of attempts) assert.equal((await call('beto', method, path, body)).status, 404, `${method} ${path}`);
    assert.equal((await call('beto', 'POST', '/api/sessions', { id: 'sessao_ana' })).status, 409);
    assert.equal((await call('ana', 'POST', '/api/sessions', { id: '../../x' })).status, 400);
    assert.equal((await call('ana', 'GET', `/api/sessao_ana/catalog/products/${product.id}`)).body.price, 10);
});

test('radar, automações, aprendizado e privacidade são privados e validados', async () => {
    const root = '/api/sessions/sessao_ana';
    const crm = require('../services/crmService');
    const chat = '5521988887777@s.whatsapp.net';
    await crm.trackInteraction('sessao_ana', chat, 'Cliente');
    const rule = { name: 'r', trigger_type: 'new_lead', actions: [{ type: 'notify', value: 'oi' }] };
    const created = await call('ana', 'POST', `${root}/automations`, rule);
    assert.equal(created.status, 201);
    const gap = await call('ana', 'POST', `${root}/gaps`, { question: 'Abre domingo?', answer: 'Não.' });
    assert.equal(gap.status, 201);

    for (const [method, path] of [['GET', '/radar'], ['GET', '/protection'], ['PUT', '/protection'], ['GET', '/evolution'], ['GET', '/automations'], ['DELETE', `/contacts/${chat}`], ['GET', `/contacts/${chat}/export`]]) {
        assert.equal((await call('beto', method, root + path)).status, 404, `${method} ${path}`);
    }
    assert.equal((await call('beto', 'POST', '/api/sessions', { id: 'sessao_beto_ia' })).status, 201);
    const other = '/api/sessions/sessao_beto_ia';
    assert.equal((await call('beto', 'DELETE', `${other}/automations/${created.body.id}`)).status, 404);
    assert.equal((await call('beto', 'PUT', `${other}/gaps/${gap.body.id}`, { answer: 'x' })).status, 404);

    assert.equal((await call('ana', 'PUT', `${root}/protection`, { pacing: { start: '20:00', end: '08:00' } })).status, 400);
    assert.equal((await call('ana', 'PUT', `${root}/protection`, { aiBudgetUsd: 5, active: false })).status, 200);
    assert.equal((await call('ana', 'GET', `${root}/protection`)).body.aiBudgetUsd, 5);
    assert.equal(ctx.sessionManager.getSession('sessao_ana').config.active, true, 'só os campos desta tela mudam');
    assert.equal((await call('ana', 'POST', `${root}/contacts/${chat}/notes`, { content: 'VIP' })).status, 201);
    assert.equal((await call('ana', 'GET', `${root}/contacts/${chat}/export`)).body.anotacoes.length, 1);
    assert.equal((await call('ana', 'GET', `${root}/evolution`)).body.gaps.length, 1);
});

test('configuração não troca o dono nem aceita webhook interno', async () => {
    await call('ana', 'POST', '/api/sessions/sessao_ana/config', { id: 'sessao_beto', name: 'Loja', companyId: 'x' });
    const [session] = (await call('ana', 'GET', '/api/sessions')).body;
    assert.deepEqual([session.id, session.name], ['sessao_ana', 'Loja']);
    assert.equal((await call('ana', 'POST', '/api/sessions/sessao_ana/config', { webhookUrl: 'http://169.254.169.254/' })).status, 400);
});

test('personalidade pode ser limpa e o modelo aposentado não fica gravado', async () => {
    const save = (changes) => call('ana', 'POST', '/api/sessions/sessao_ana/config', changes);
    const config = () => ctx.sessionManager.getSession('sessao_ana').config;
    await save({ systemPrompt: 'Vendedor', objective: 'Vender', model: 'deepseek/deepseek-r1' });
    assert.deepEqual([config().systemPrompt, config().model], ['Vendedor', undefined]);
    await save({ systemPrompt: '', name: 'Loja' });
    assert.deepEqual([config().systemPrompt, config().objective], ['', 'Vender'], 'só apaga o campo enviado vazio');

    // Bots gravados por versões antigas voltam ao modelo padrão ao abrir.
    const old = new (require('../services/sessionManager'))({ emit() {} });
    old.addSession = async (loaded) => old.sessions.set(loaded.id, { config: loaded });
    await db.run("UPDATE sessions SET config = json_set(config, '$.model', 'deepseek/deepseek-r1') WHERE id = 'sessao_ana'");
    await old.initialize();
    clearInterval(old.healingTimer);
    assert.equal(old.sessions.get('sessao_ana').config.model, undefined);
});

test('conexão parada volta a pedido, e a de um bot já pareado volta sozinha', async () => {
    const conn = new (require('../services/baileys/connection'))({ emit() {} }, {}, 'x', () => null);
    let starts = 0;
    conn.start = async () => starts++;
    const manager = new (require('../services/sessionManager'))({ emit() {} });
    manager.sessions.set('x', { config: { active: false }, connection: conn });
    manager.heal();
    assert.equal(starts, 0, 'nunca pareado e desligado: não gera código sem ninguém olhando');
    conn.reconnectAttempts = 10;
    await conn.wake();
    assert.deepEqual([starts, conn.reconnectAttempts], [1, 0]);
    conn.paired = true;
    manager.heal();
    assert.equal(starts, 2, 'IA desligada, mas o WhatsApp continua em uso');
    conn.qrCode = 'data:';
    await conn.wake();
    assert.equal(starts, 2, 'não derruba o que já está em andamento');
});

test('respostas rápidas são privadas por empresa', async () => {
    const [category] = (await call('ana', 'GET', '/api/quick-replies/categories')).body;
    const reply = (await call('ana', 'POST', '/api/quick-replies', { category_id: category.id, title: 'T', content: 'C' })).body;
    assert.equal((await call('ana', 'GET', '/api/quick-replies')).body.length, 1);
    assert.equal((await call('beto', 'GET', '/api/quick-replies')).body.length, 0);
    assert.equal((await call('beto', 'DELETE', `/api/quick-replies/${reply.id}`)).status, 404);
});

test('dono entra com senha ou link de uso único, e trocar a senha derruba os acessos antigos', async () => {
    await owner.setPassword('senha-de-teste');
    assert.equal((await call(null, 'POST', '/api/auth/login', { password: 'errada' })).status, 401);
    const { token } = (await call(null, 'POST', '/api/auth/login', { password: 'senha-de-teste' })).body;
    const auth = (t) => ({ Authorization: `Bearer ${t}` });
    assert.equal((await call(null, 'GET', '/api/auth/me', null, auth(token))).status, 200);
    const code = owner.createLink().split('=')[1];
    assert.equal((await call(null, 'POST', '/api/auth/link', { code })).status, 200);
    assert.equal((await call(null, 'POST', '/api/auth/link', { code })).status, 401);
    assert.equal((await call(null, 'POST', '/api/auth/password', { current: 'x', next: 'outra-senha' }, auth(token))).status, 400);
    const changed = await call(null, 'POST', '/api/auth/password', { current: 'senha-de-teste', next: 'outra-senha' }, auth(token));
    assert.equal((await call(null, 'GET', '/api/auth/me', null, auth(changed.body.token))).status, 200);
    assert.equal((await call(null, 'GET', '/api/auth/me', null, auth(token))).status, 401);
});

test('rotas do Muse exigem a chave local; o painel também aceita o login', async () => {
    assert.equal((await call('ana', 'POST', '/api/agente', { comando: 'status' })).status, 401);
    assert.equal((await call(null, 'POST', '/api/agente/painel', { op: 'estado' })).status, 401);
    assert.equal((await call('ana', 'POST', '/api/agente/painel', { op: 'estado' })).status, 200);
    const space = { 'x-multbot-chave': SPACE_KEY };
    assert.equal((await call(null, 'POST', '/api/agente/painel', { op: 'estado' }, space)).status, 200);
    assert.equal((await call(null, 'POST', '/api/agente', { comando: 'status' }, space)).status, 401, 'a chave do Espaço só abre o painel');
    const local = { 'x-multbot-chave': LOCAL_KEY };
    const status = await call(null, 'POST', '/api/agente', { comando: 'status' }, local);
    assert.equal(status.body.codigo, 0);
    assert.match(status.body.texto, /não conectado/);
    assert.equal((await call(null, 'POST', '/api/agente/painel', { op: 'constructor' }, local)).status, 404);
});

test('tempo real exige login e entrega só para a empresa dona', async () => {
    const open = (auth) => connect(base, { auth, transports: ['websocket'], reconnection: false, forceNew: true });
    const anonymous = open({});
    await new Promise((r) => anonymous.once('connect_error', r));

    const ana = open({ token: users.ana.token });
    const beto = open({ token: users.beto.token });
    const leaked = [];
    beto.onAny((event) => leaked.push(event));
    const sessions = await new Promise((r) => ana.once('sessions', r));
    assert.deepEqual(sessions.map((s) => s.id), ['sessao_ana']);
    if (!beto.connected) await new Promise((r) => beto.once('connect', r));

    const denied = new Promise((r) => beto.once('actionError', r));
    beto.emit('updateConfig', { sessionId: 'sessao_ana', config: { name: 'invadida' } });
    await denied;

    leaked.length = 0;
    const updated = new Promise((r) => ana.once('configUpdated', r));
    ana.emit('updateConfig', { sessionId: 'sessao_ana', config: { name: 'Nova' } });
    assert.equal((await updated).config.name, 'Nova');
    await new Promise((r) => setTimeout(r, 80));
    assert.deepEqual(leaked, []);
    ana.close();
    beto.close();
});

test('API externa valida a chave e a mídia', async () => {
    const [{ apiExternalKey }] = (await call('ana', 'GET', '/api/sessions')).body;
    const headers = { 'x-api-key': apiExternalKey };
    assert.equal((await call(null, 'GET', '/api/external/status', null, headers)).status, 200);
    assert.equal((await call(null, 'GET', '/api/external/status', null, { 'x-api-key': 'errada' })).status, 403);
    assert.equal((await call(null, 'GET', '/api/external/health')).body.sessions, undefined);
    ctx.sessionManager.getSession('sessao_ana').connection.isConnected = true;
    const res = await call(null, 'POST', '/api/external/send-message', { phone: '5521999999999', type: 'document', mediaUrl: 'C:/Windows/win.ini' }, headers);
    assert.equal(res.status, 400);
    ctx.sessionManager.getSession('sessao_ana').connection.isConnected = false;
});
