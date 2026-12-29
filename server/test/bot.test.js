const { db, fakeSock, incoming, waitFor } = require('./helpers');
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const openRouter = require('../services/ai/openrouter');
const { handleMessage, handleManualReply } = require('../services/baileys/messageHandler');
const crm = require('../services/crmService');
const catalog = require('../services/catalogService');
const orders = require('../services/orderService');
const scheduling = require('../services/schedulingService');
const followup = require('../services/followupService');
const broadcast = require('../services/broadcastService');
const stats = require('../services/statsService');
const { localDate } = require('../utils/dates');

const io = { emit() {} };
const base = { active: true, provider: 'openrouter', audience: 'all', apiKey: 'k', debounceMs: 30, typingDelay: false, crmActive: false };
let answer;
let calls;
let n = 0;
const newChat = () => `55219${String(++n).padStart(8, '0')}@s.whatsapp.net`;

before(() => db.ready);
after(() => db.close());
beforeEach(() => {
    calls = [];
    answer = 'Olá!';
    openRouter.complete = async (key, params) => {
        calls.push(params);
        if (answer instanceof Error) throw answer;
        return typeof answer === 'function' ? answer(params) : answer;
    };
});
const talk = async (sock, chat, text, config) => {
    const count = sock.sent.length;
    await handleMessage(sock, incoming(chat, text), config, io);
    await waitFor(() => sock.sent.length > count);
    await new Promise((r) => setTimeout(r, 60));
};

test('junta mensagens seguidas em uma resposta e mantém conversas de empresas separadas', async () => {
    const chat = newChat();
    const sock = fakeSock();
    const config = { ...base, id: 'juntar', debounceMs: 400 };
    await handleMessage(sock, incoming(chat, 'oi'), config, io);
    await handleMessage(sock, incoming(chat, 'quanto custa?'), config, io);
    await waitFor(() => sock.sent.length === 1);
    assert.equal(calls.length, 1);

    const other = fakeSock();
    await talk(other, chat, 'olá outra loja', { ...base, id: 'outra' });
    assert.doesNotMatch(JSON.stringify(calls[1].messages), /quanto custa/);
});

test('IA adiciona ao carrinho com o preço do catálogo e confirma o pedido', async () => {
    const config = { ...base, id: 'loja', catalogEnabled: true };
    const product = await catalog.addProduct('loja', { name: 'Pizza Calabresa', price: 40 });
    const chat = newChat();
    const sock = fakeSock();
    answer = `Anotado!\n[[ADD_CART: id=${product.id}, qty=2]]`;
    await talk(sock, chat, 'bom dia, tudo certo?', config);
    assert.equal(sock.sent.at(-1).text, 'Anotado!');
    const order = await waitFor(() => orders.getActiveOrder('loja', chat));
    assert.equal(order.total, 80);

    await talk(sock, chat, 'confirmar pedido', config);
    assert.match(sock.sent.at(-1).text, /Pedido confirmado/);
    assert.equal(await orders.getActiveOrder('loja', chat), undefined);
    const notes = await db.all("SELECT * FROM notifications WHERE session_id = 'loja' AND type = 'order'");
    assert.equal(notes.length, 1);
});

test('pedido em linguagem natural ignora preço sugerido pela IA', async () => {
    const config = { ...base, id: 'loja2', catalogEnabled: true };
    const product = await catalog.addProduct('loja2', { name: 'Coca-Cola', price: 8 });
    const chat = newChat();
    const sock = fakeSock();
    answer = JSON.stringify({ items: [{ product_id: product.id, quantity: 3, unit_price: 0.01 }] });
    await talk(sock, chat, 'quero 3 coca por favor', config);
    assert.equal((await orders.getActiveOrder('loja2', chat)).total, 24);
});

test('envia PIX estático para a chave do lojista', async () => {
    const config = { ...base, id: 'loja3', catalogEnabled: true, efipay_pix_key: 'loja@pix.com', signature: 'Loja' };
    const product = await catalog.addProduct('loja3', { name: 'Bolo', price: 50 });
    const chat = newChat();
    const sock = fakeSock();
    answer = `[[AUTOPAY: product_id=${product.id}]]`;
    await talk(sock, chat, 'pode mandar a chave', config);
    await waitFor(() => sock.sent.length >= 2);
    assert.ok(Buffer.isBuffer(sock.sent[0].image));
    assert.match(sock.sent[1].text, /loja@pix\.com.*540550\.00/);
});

test('agenda no horário local e avisa quando está ocupado', async () => {
    const config = { ...base, id: 'clinica', schedulingEnabled: true };
    const date = localDate(new Date(Date.now() + 3 * 86400000));
    answer = `Agendado!\n[[AGENDAR: data=${date}, hora=14:00, nome=Ana, servico=Limpeza]]`;
    await talk(fakeSock(), newChat(), 'agendar às 14h', config);
    const [row] = await waitFor(async () => {
        const rows = await db.all("SELECT * FROM scheduling_appointments WHERE session_id = 'clinica'");
        return rows.length && rows;
    });
    assert.equal(new Date(row.start_time).getHours(), 14);

    const sock = fakeSock();
    await talk(sock, newChat(), 'agendar às 14h', config);
    assert.match(sock.sent.map((m) => m.text).join('\n'), /acabou de ser ocupado/);
    assert.equal((await db.all("SELECT * FROM scheduling_appointments WHERE session_id = 'clinica'")).length, 1);
});

test('horários livres usam o dia da semana correto', async () => {
    const day = new Date(Date.now() + 2 * 86400000);
    await scheduling.setAvailability('agenda', [{ day_of_week: day.getDay(), start_time: '09:00', end_time: '11:00' }]);
    const slots = await scheduling.getAvailableSlots('agenda', localDate(day));
    assert.deepEqual(slots.map((s) => new Date(s.start).getHours()), [9, 10]);
});

test('resposta humana pausa o robô e entra no histórico', async () => {
    const config = { ...base, id: 'humano' };
    const chat = newChat();
    const sock = fakeSock();
    await talk(sock, chat, 'oi', config);
    await handleManualReply(sock, incoming(chat, 'Aqui é o João', { fromMe: true }), config, io);
    const count = sock.sent.length;
    await handleMessage(sock, incoming(chat, 'obrigada'), config, io);
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(sock.sent.length, count);
    assert.equal((await db.all('SELECT * FROM messages WHERE session_id = ? AND content = ?', ['humano', 'Aqui é o João'])).length, 1);
});

test('desligado, em grupo ou fora da lista: não responde nem grava nada', async () => {
    const sock = fakeSock();
    const friend = newChat();
    const group = '120363000000000000@g.us';
    const testing = { ...base, id: 'teste', allowGroups: true, audience: 'list', authorized: ['5521987654321', '5511912345678'] };
    const open = { ...testing, audience: 'all' };
    for (const [chat, config] of [
        [friend, { ...open, active: false }],
        [friend, testing],
        [friend, { ...testing, authorized: [] }], // lista vazia não pode liberar para todos
        [group, testing],
        [group, { ...open, allowGroups: false }]
    ]) {
        await handleManualReply(sock, incoming(chat, 'assunto particular', { fromMe: true }), config, io);
        await handleMessage(sock, incoming(chat, 'assunto particular'), config, io);
    }
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(sock.sent.length, 0);
    assert.deepEqual(await db.all("SELECT * FROM messages WHERE session_id = 'teste'"), []);

    // Com ou sem o nono dígito, é o mesmo celular.
    await talk(sock, '552187654321@s.whatsapp.net', 'oi', testing);
    await talk(sock, '5511912345678@s.whatsapp.net', 'oi', testing);
    await talk(sock, group, 'oi', open);
    assert.equal(sock.sent.length, 3);
});

test('falha da IA avisa o lojista sem expor detalhes ao cliente', async () => {
    const sock = fakeSock();
    answer = Object.assign(new Error('402 Insufficient credits'), { status: 402 });
    await talk(sock, newChat(), 'oi', { ...base, id: 'semcredito' });
    assert.doesNotMatch(sock.sent[0].text, /cr[eé]dito|OpenRouter|API/i);
    const [note] = await db.all("SELECT * FROM notifications WHERE session_id = 'semcredito'");
    assert.match(note.message, /créditos/);
});

test('contato @lid usa o número real', async () => {
    const chat = newChat();
    const sock = fakeSock();
    await handleMessage(sock, incoming('999@lid', 'oi', { remoteJidAlt: chat }), { ...base, id: 'lid' }, io);
    await waitFor(() => sock.sent.length);
    assert.equal(sock.sent[0].jid, chat);
});

test('recuperação de inativos envia uma vez por silêncio e respeita quem respondeu', async () => {
    const id = 'recuperar';
    const chat = newChat();
    const lead = await crm.trackInteraction(id, chat, 'Ana');
    const seq = await followup.createSequence(id, 'Volta', 'INACTIVITY');
    await followup.updateSteps(seq.id, [{ delay_seconds: 60, message_content: 'Ainda por aí?' }]);
    const old = Date.now() - 3600000;
    const say = (role, at) => db.run('INSERT INTO messages (session_id, chat_id, role, content, timestamp) VALUES (?, ?, ?, ?, ?)', [id, chat, role, 'x', at]);
    const jobs = () => db.all('SELECT * FROM followup_jobs WHERE lead_id = ?', [lead.id]);

    await say('user', old);
    await db.run("UPDATE leads SET last_message_from = 'user', last_update = ? WHERE id = ?", [old, lead.id]);
    await followup.processRecovery();
    assert.equal((await jobs()).length, 0, 'cliente falou por último');

    await db.run("UPDATE leads SET last_message_from = 'bot' WHERE id = ?", [lead.id]);
    await followup.processRecovery();
    await db.run("UPDATE followup_jobs SET status = 'completed'");
    await followup.processRecovery();
    assert.equal((await jobs()).length, 1, 'não repete enquanto o cliente não voltar');
});

test('SAIR retira o contato dos próximos disparos', async () => {
    const id = 'disparo';
    const chat = newChat();
    const other = newChat();
    const sock = fakeSock();
    await talk(sock, chat, 'SAIR', { ...base, id });
    sock.sent.length = 0;
    const manager = { getSession: () => ({ connection: { isConnected: true, sock } }) };
    await broadcast.start(id, 'camp1', [{ chatId: chat, name: 'A' }, { chatId: other, name: 'Bia' }], { type: 'text', content: 'Oi {nome}' }, { minDelay: 1, maxDelay: 2 }, manager);
    await waitFor(async () => (await broadcast.getStatus('camp1')).status === 'completed');
    assert.deepEqual(sock.sent.map((m) => [m.jid, m.text]), [[other, 'Oi Bia']]);
    await broadcast.removeCampaign('camp1');
    assert.equal(await broadcast.getStatus('camp1'), null);
    await assert.rejects(broadcast.start(id, 'camp2', [{ chatId: other }], { type: 'image', mediaUrl: '../../database.sqlite' }, {}, manager));
});

test('relatório conta o funil e o tempo de resposta', async () => {
    const id = 'relatorio';
    const chat = newChat();
    await crm.trackInteraction(id, chat, 'Ana');
    const t = Date.now() - 600000;
    for (const [role, at] of [['user', t], ['assistant', t + 120000]]) {
        await db.run('INSERT INTO messages (session_id, chat_id, role, content, timestamp) VALUES (?, ?, ?, ?, ?)', [id, chat, role, 'x', at]);
    }
    const result = await stats.getDashboardStats(id, '7d');
    assert.equal(result.funnel.new, 1);
    assert.equal(result.avgResponseTime, 2);
    assert.equal(result.totalMessages, 2);
    assert.deepEqual(result.previous, { totalLeads: 0, totalMessages: 0, totalOrders: 0, revenue: 0 });
    await db.run("INSERT INTO messages (session_id, chat_id, role, content, timestamp) VALUES (?, ?, 'user', 'x', ?)", [id, chat, Date.now() - 10 * 86400000]);
    assert.equal((await stats.getDashboardStats(id, '7d')).previous.totalMessages, 1, 'compara com o período anterior');
});
