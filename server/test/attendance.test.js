/** Atendimento do dia a dia: catálogo, agenda, funil, sequências, agendamentos, links e avaliações. */
const { db, say, waitFor, pause, incoming, createWorld } = require('./helpers');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const handler = require('../services/baileys/messageHandler');
const catalog = require('../services/catalogService');
const chatService = require('../services/chatService');
const crm = require('../services/crmService');
const followup = require('../services/followupService');
const orders = require('../services/orderService');
const ratings = require('../services/ratingService');
const scheduled = require('../services/scheduledService');
const scheduling = require('../services/schedulingService');
const { localDate } = require('../utils/dates');

let w;
before(async () => (w = await createWorld()));
after(() => db.close());

test('junta mensagens seguidas em uma resposta e mantém os WhatsApps separados', async () => {
    const chat = w.newChat();
    const shop = w.open('juntar', { debounceMs: 200 });
    await handler.handleMessage(shop.sock, incoming(chat, 'oi'), shop.config, () => shop.config);
    await w.receive(shop, chat, 'quanto custa?');
    const text = await w.next();
    assert.match(text, /oi\n.*quanto custa\?/);
    await w.bridge.ignore(w.refOf(text));
    const other = await w.talk(w.open('outra'), chat, 'olá outra loja');
    assert.doesNotMatch(other.prompt, /quanto custa/);
    await w.bridge.ignore(other.ref);
});

test('o Muse põe no carrinho com o preço do catálogo, e o contato confirma', async () => {
    const shop = w.open('loja', { catalogEnabled: true });
    const product = await catalog.addProduct('loja', { name: 'Pizza Calabresa', price: 40 });
    const chat = w.newChat();
    await w.talk(shop, chat, 'bom dia, tudo certo?', `Anotado!\n[[ADD_CART: id=${product.id}, qty=2]]`);
    assert.equal(shop.sock.sent.at(-1).text, 'Anotado!');
    assert.equal((await orders.getActiveOrder('loja', chat)).total, 80);
    await w.receive(shop, chat, 'confirmar pedido');
    await waitFor(() => /Pedido confirmado/.test(shop.sock.sent.at(-1).text));
    assert.equal(await orders.getActiveOrder('loja', chat), undefined);
    assert.equal((await db.all("SELECT * FROM notifications WHERE session_id = 'loja' AND type = 'order'")).length, 1);
});

test('PIX vai para a chave do lojista, com o valor do catálogo', async () => {
    const shop = w.open('loja3', { catalogEnabled: true, efipay_pix_key: 'loja@pix.com', signature: 'Loja' });
    const product = await catalog.addProduct('loja3', { name: 'Bolo', price: 50 });
    await w.talk(shop, w.newChat(), 'pode mandar a chave', `Segue! [[AUTOPAY: product_id=${product.id}]]`);
    const image = shop.sock.sent.find((m) => m.image);
    assert.ok(Buffer.isBuffer(image.image));
    assert.ok(shop.sock.sent.some((m) => /loja@pix\.com.*540550\.00/.test(m.text || '')));
});

test('produto: preço em qualquer formato, categoria criada na hora e só do próprio WhatsApp', async () => {
    const a = await catalog.addProduct('cat', { name: 'Corte', price: '1.234,50', category: 'Cabelo' });
    await catalog.addProduct('cat', { name: 'Barba', price: 'R$ 35', category: 'cabelo' });
    const list = await catalog.getProducts('cat');
    assert.deepEqual(list.map((p) => [p.name, p.price, p.category]), [['Corte', 1234.5, 'Cabelo'], ['Barba', 35, 'Cabelo']]);
    await assert.rejects(catalog.addProduct('cat', { name: 'Grátis', price: 0 }), /maior que zero/);
    await assert.rejects(catalog.updateProduct('outro', a.id, { price: 1 }), /não encontrado/);
    await catalog.updateProduct('cat', a.id, { available: false });
    assert.match(await catalog.getFormattedCatalog('cat'), /\*Cabelo\*\n• Barba: R\$ 35,00$/);
});

test('agenda no horário local, avisa quando está ocupado e lembra o cliente uma vez', async () => {
    const shop = w.open('clinica', { schedulingEnabled: true, reminders: { enabled: true, hours: 24, text: 'Oi, {primeiro_nome}! Lembrete: {servico} às {hora}.' } });
    await scheduling.setAvailability('clinica', Array.from({ length: 7 }, (_, d) => ({ day_of_week: d, start_time: '08:00', end_time: '18:00' })));
    const date = localDate(new Date(Date.now() + 86400000));
    const ana = w.newChat();
    const { prompt } = await w.talk(shop, ana, 'agendar às 14h', `Agendado!\n[[AGENDAR: data=${date}, hora=14:00, nome=Ana Lima, servico=Limpeza]]`);
    assert.match(prompt, /HORÁRIOS/);
    const [row] = await db.all("SELECT * FROM scheduling_appointments WHERE session_id = 'clinica'");
    assert.equal(new Date(row.start_time).getHours(), 14);
    const bia = w.newChat();
    await w.talk(shop, bia, 'agendar às 14h', `Agendado!\n[[AGENDAR: data=${date}, hora=14:00, nome=Bia, servico=Limpeza]]`);
    assert.match(shop.sock.sent.map((m) => m.text).join('\n'), /acabou de ser ocupado/);
    assert.equal((await db.all("SELECT * FROM scheduling_appointments WHERE session_id = 'clinica'")).length, 1);

    const due = row.start_time - 3 * 3600000;
    for (let i = 0; i < 2; i++) await scheduling.remindDue(chatService, w.sessionManager, due);
    const reminders = shop.sock.sent.filter((m) => /Lembrete/.test(m.text || ''));
    assert.deepEqual(reminders.map((m) => [m.jid, m.text]), [[ana, 'Oi, Ana! Lembrete: Limpeza às 14:00.']]);

    const slots = await scheduling.getAvailableSlots('clinica', date, 60);
    assert.ok(!slots.some((s) => new Date(s.start).getHours() === 14), 'o horário ocupado não é oferecido');
    assert.ok(slots.some((s) => new Date(s.start).getHours() === 15));
});

test('resposta do dono pelo celular pausa o Muse e entra no histórico', async () => {
    const shop = w.open('humano');
    const chat = w.newChat();
    await w.talk(shop, chat, 'oi', 'Olá!');
    await handler.handleManualReply(shop.sock, incoming(chat, 'Aqui é o João', { fromMe: true }), shop.config);
    const { prompt } = await w.talk(shop, chat, 'obrigada');
    assert.equal(prompt, '');
    const [row] = await db.all('SELECT * FROM messages WHERE session_id = ? AND content = ?', ['humano', 'Aqui é o João']);
    assert.equal(row.author, 'dono');
});

test('em grupo ou fora da lista: não responde nem grava nada', async () => {
    const friend = w.newChat();
    const group = '120363000000000000@g.us';
    const list = { audience: 'list', allowGroups: true, authorized: ['5521987654321', '5511912345678'] };
    for (const [chat, config] of [
        [friend, list],
        [friend, { ...list, authorized: [] }], // lista vazia não pode liberar para todos
        [friend, { audience: 'all', blocked: [friend.split('@')[0]] }],
        [group, list],
        [group, { audience: 'all', allowGroups: false }]
    ]) {
        const shop = w.open('teste', { authorized: [], blocked: [], ...config });
        await handler.handleManualReply(shop.sock, incoming(chat, 'assunto particular', { fromMe: true }), shop.config);
        assert.equal((await w.talk(shop, chat, 'assunto particular')).prompt, '');
    }
    assert.deepEqual(await db.all("SELECT * FROM messages WHERE session_id = 'teste'"), []);

    // Com ou sem o nono dígito, é o mesmo celular.
    const shop = w.open('teste', { ...list, blocked: [] });
    for (const chat of ['552187654321@s.whatsapp.net', '5511912345678@s.whatsapp.net']) assert.ok((await w.talk(shop, chat, 'oi', 'Olá!')).ref, chat);
});

test('em grupo liberado, o Muse só entra quando chamam', async () => {
    const group = '120363000000000001@g.us';
    const shop = w.open('grupo', { audience: 'all', allowGroups: true });
    shop.sock.groupMetadata = async () => ({ subject: 'Condomínio' });
    assert.equal((await w.talk(shop, group, 'bom dia, pessoal')).prompt, '');
    assert.equal(await crm.getLead('grupo', group), null, 'a conversa dos outros não é gravada');
    const called = { extendedTextMessage: { text: '@5511900000000 que horas abre?', contextInfo: { mentionedJid: ['5511900000000@s.whatsapp.net'] } } };
    await w.receive(shop, group, { ...incoming(group, ''), pushName: 'Bia', message: called });
    const text = await w.next();
    assert.match(text, /Bia: @5511900000000 que horas abre\?/);
    assert.equal((await crm.getLead('grupo', group)).name, 'Condomínio');
    await w.bridge.answer(w.refOf(text), 'Às 8h.');
    assert.equal(shop.sock.sent.at(-1).jid, group);
    await handler.handleManualReply(shop.sock, incoming(group, 'eu mesmo respondo', { fromMe: true }), shop.config);
    assert.ok(!(await crm.getLead('grupo', group)).bot_paused, 'o dono falar no grupo não tira o Muse');
});

test('contato @lid usa o número real', async () => {
    const chat = w.newChat();
    const shop = w.open('lid');
    await w.receive(shop, '999@lid', 'oi', { remoteJidAlt: chat });
    const text = await w.next();
    await w.bridge.answer(w.refOf(text), 'Olá!');
    assert.equal(shop.sock.sent[0].jid, chat);
});

test('funil: valor por etapa, histórico das mudanças e etapas editáveis sem perder ninguém', async () => {
    const id = 'funil';
    w.open(id, { crmActive: true });
    const chat = w.newChat();
    await crm.trackInteraction(id, chat, 'Ana');
    const columns = await crm.getColumns(id);
    await crm.updateLeadStatus(id, chat, columns[2].id);
    await crm.updateLead(id, chat, { value: 1500 });
    assert.equal((await db.all('SELECT * FROM stage_events WHERE session_id = ? AND chat_id = ?', [id, chat])).at(-1).to_stage, columns[2].id);
    // Tirar a etapa onde a Ana está não a faz sumir.
    await crm.saveColumns(id, [{ id: columns[0].id, title: 'Chegou', kind: 'aberta' }, { title: 'Visita', kind: 'aberta' }, { id: columns[3].id, title: 'Vendido', kind: 'ganho' }]);
    assert.deepEqual((await crm.getColumns(id)).map((c) => [c.title, c.kind]), [['Chegou', 'aberta'], ['Visita', 'aberta'], ['Vendido', 'ganho']]);
    assert.equal((await crm.getLead(id, chat)).status, columns[0].id);
    await assert.rejects(crm.saveColumns(id, []), /etapa/i);
});

test('sequência: recupera quem sumiu uma vez por silêncio, e um passo pode ser escrito pelo Muse', async () => {
    const id = 'recuperar';
    const shop = w.open(id);
    const chat = w.newChat();
    const lead = await crm.trackInteraction(id, chat, 'Ana');
    const sequence = await followup.saveSequence(id, null, {
        name: 'Volta', trigger_type: 'INACTIVITY', steps: [{ delay_seconds: 60, message_content: 'Ainda por aí, {primeiro_nome}?' }, { delay_seconds: 60, message_type: 'pedido', message_content: 'Pergunte se ainda tem interesse' }]
    });
    await followup.toggleSequence(id, sequence, true);
    const old = Date.now() - 3600000;
    const jobs = () => db.all('SELECT * FROM followup_jobs WHERE lead_id = ?', [lead.id]);
    await say(id, chat, 'user', 'x', old);
    await db.run("UPDATE leads SET last_message_from = 'user', last_update = ? WHERE id = ?", [old, lead.id]);
    await followup.processRecovery();
    assert.equal((await jobs()).length, 0, 'cliente falou por último');
    await db.run("UPDATE leads SET last_message_from = 'bot' WHERE id = ?", [lead.id]);
    await followup.processRecovery();
    assert.equal((await jobs()).length, 1);
    await db.run('UPDATE followup_jobs SET next_run_at = 1 WHERE lead_id = ?', [lead.id]);
    await followup.processJobs(chatService, w.sessionManager);
    assert.equal(shop.sock.sent.at(-1).text, 'Ainda por aí, Ana?');
    await db.run('UPDATE followup_jobs SET next_run_at = 1 WHERE lead_id = ?', [lead.id]);
    await followup.processJobs(chatService, w.sessionManager);
    const task = await w.next();
    assert.match(task, /PEDIDO DO DONO PARA ESTA CONVERSA: Pergunte se ainda tem interesse/);
    assert.match((await w.run('responder', [w.refOf(task)], 'Oi, Ana! Ainda quer?')).texto, /^Enviada\./);
    await followup.processRecovery();
    assert.equal((await jobs()).filter((j) => j.status === 'pending').length, 0, 'não repete enquanto o cliente não voltar');
});

test('mensagem agendada sai na hora, uma vez, e não sai para quem pediu para parar', async () => {
    const id = 'agendadas';
    const shop = w.open(id);
    const [ana, bia] = [w.newChat(), w.newChat()];
    for (const [chat, name] of [[ana, 'Ana'], [bia, 'Bia']]) {
        await crm.trackInteraction(id, chat, name);
        await scheduled.create(id, chat, { kind: 'texto', content: 'Oi, {primeiro_nome}! Lembrete.', runAt: Date.now() + 3600000 });
    }
    await assert.rejects(scheduled.create(id, ana, { kind: 'texto', content: 'x', runAt: Date.now() - 1000 }), /futur|passou|hora/i);
    await crm.setOptOut(id, bia, true);
    await scheduled.sendDue(chatService, w.sessionManager);
    assert.equal(shop.sock.sent.length, 0);
    for (let i = 0; i < 2; i++) await scheduled.sendDue(chatService, w.sessionManager, Date.now() + 3700000);
    assert.deepEqual(shop.sock.sent.map((m) => [m.jid, m.text]), [[ana, 'Oi, Ana! Lembrete.']]);
});

test('link rastreável etiqueta quem chega por ele', async () => {
    const id = 'links';
    const shop = w.open(id);
    const links = require('../services/linkService');
    const link = await links.save(id, null, { name: 'Instagram', message: 'Oi! Vim pelo Instagram', tag: 'instagram' });
    assert.ok(link);
    const chat = w.newChat();
    const { ref } = await w.talk(shop, chat, 'Oi! Vim pelo Instagram');
    await w.bridge.ignore(ref);
    assert.deepEqual((await crm.getLead(id, chat)).tags, ['instagram']);
    const [row] = await links.list(id);
    assert.deepEqual([row.total ?? row.hits, row.novos ?? row.fresh], [1, 1]);
});

test('avaliação: pergunta uma vez depois do atendimento, guarda a nota e agradece', async () => {
    const id = 'nota';
    const shop = w.open(id, { rating: { enabled: true, hours: 1, text: 'De 1 a 5, como foi?' }, crmActive: true });
    const chat = w.newChat();
    await crm.trackInteraction(id, chat, 'Ana');
    const old = Date.now() - 2 * 3600000;
    await say(id, chat, 'user', 'oi', old - 90000);
    await say(id, chat, 'user', 'quero marcar', old - 60000);
    await say(id, chat, 'assistant', 'marcado', old);
    await db.run("UPDATE leads SET last_update = ?, last_message_from = 'bot' WHERE session_id = ?", [old, id]);
    for (let i = 0; i < 2; i++) await ratings.askDue(chatService, w.sessionManager);
    assert.deepEqual(shop.sock.sent.map((m) => m.text), ['De 1 a 5, como foi?']);
    assert.equal((await w.talk(shop, chat, '5 ótimo atendimento')).prompt, '', 'a nota não vai para o Muse');
    const [row] = await db.all('SELECT * FROM ratings WHERE session_id = ?', [id]);
    assert.equal(row.score, 5);
    assert.equal(shop.sock.sent.length, 2);
});

test('confirmação de entrega e leitura chega à mensagem e nunca volta atrás', async () => {
    const id = 'recibo';
    w.open(id);
    const chat = w.newChat();
    await crm.trackInteraction(id, chat, 'Ana');
    const history = require('../services/storage/chatHistory');
    await history.addMessage(id, chat, 'assistant', 'oi', { waId: 'W1', author: 'dono' });
    await history.receipt(id, 'W1', 'lido');
    await history.receipt(id, 'W1', 'entregue');
    assert.equal((await db.get("SELECT status FROM messages WHERE wa_id = 'W1'")).status, 'lido');
    await pause(1);
});
