/** Disparos: só para quem aceitou, um por vez, com saída sempre à mão. */
const fs = require('fs');
const path = require('path');
const { dir, db, files, incoming, waitFor, pause, createWorld } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('child_process');
const { readPhone, LEAVE, tick } = require('../services/campaignService');
const chatHistory = require('../services/storage/chatHistory');
const crm = require('../services/crmService');

const FFMPEG = (() => {
    try {
        return require.resolve('@ffmpeg-installer/linux-x64/ffmpeg');
    } catch {
        return 'ffmpeg';
    }
})();
const ANA = '551187654321@s.whatsapp.net'; // o WhatsApp devolve sem o nono dígito
const pace = { intervalo: 20, limite: 100, inicio: '00:00', fim: '23:59', domingo: true };
let w;
let shop;
let sock;
const step = () => tick(w.sessionManager);
/** Deixa o último envio no passado, para o próximo poder sair. */
const next = async () => {
    await db.run('UPDATE disparo_contatos SET sent_at = sent_at - 60000 WHERE sent_at IS NOT NULL');
    await step();
};
const campaign = async (id) => (await w.see('disparos')).campanhas.find((c) => c.id === id);
const hear = (jid, text) => shop.session.connection.onMessages(sock, { type: 'notify', messages: [incoming(jid, text)] });
async function create(contatos, versoes, colunas = []) {
    const { resultado } = await w.op('disparoCriar', { nome: 'Teste' });
    const id = resultado.disparoCriado;
    await w.op('disparoContatos', { id, inicio: true, colunas, contatos });
    await w.op('disparoSalvar', { id, versoes, ritmo: pace });
    return id;
}

test.before(async () => {
    w = await createWorld();
    shop = w.open('principal', { audience: 'list', authorized: [] });
    ({ sock } = shop);
    execFileSync(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=duration=1', path.join(files.OUTBOX, 'oi.ogg')]);
    fs.writeFileSync(path.join(files.OUTBOX, 'foto.png'), 'foto');
    sock.onWhatsApp = async (jid) => (jid.startsWith('5511911111111') ? [] : [{ exists: true, jid: jid.replace(/^(55\d{2})9(\d{8})@/, '$1$2@') }]);
});
test.after(() => db.close());

test('telefones em qualquer formato e pedidos de saída', () => {
    assert.equal(readPhone('55 11 98765-4321'), '5511987654321');
    assert.equal(readPhone('(011) 98765-4321'), '5511987654321');
    assert.equal(readPhone('55 98765-4321'), '5555987654321', 'DDD 55 sem código do país');
    assert.equal(readPhone('+351 912 345 678'), '351912345678');
    for (const bad of ['', '1234', '5511', '55119876543210', 'abc']) assert.equal(readPhone(bad), null, bad);
    for (const t of ['PARAR', 'parar.', 'Não quero mais receber', 'me tire da lista']) assert.ok(LEAVE.test(t), t);
    for (const t of ['pode parar na minha casa?', 'quero receber', 'sair às 5?']) assert.ok(!LEAVE.test(t), t);
});

test('só inicia com o aceite, alterna as versões e sempre oferece a saída', async () => {
    const people = [
        { telefone: '11 98765-4321', nome: 'Ana Souza', dados: { Cidade: 'Santos' } },
        { telefone: '551187654321', nome: 'Ana repetida' },
        { telefone: '5511911111111', nome: 'Sem WhatsApp' },
        { telefone: '123', nome: 'Errado' },
        { telefone: '5521987654321', nome: 'Bia' },
        { telefone: '5531987654321', nome: 'Caio' }
    ];
    const id = await create(people, [{ texto: 'Oi, {primeiro_nome}! Tudo bem em {cidade}?' }, { arquivo: 'oi.ogg' }, { texto: 'Veja', arquivo: 'foto.png' }], ['Cidade']);
    assert.equal((await campaign(id)).total, 4, 'sem repetidos nem inválidos');
    await assert.rejects(w.op('disparoIniciar', { id }), /aceitaram/);
    await step();
    assert.equal(sock.sent.length, 0, 'rascunho não envia');

    await w.op('disparoSalvar', { id, etiqueta: 'natal', atender: false });
    await w.op('disparoIniciar', { id, aceitaram: true });
    await step();
    assert.deepEqual(sock.sent.map((m) => m.jid), [ANA]);
    assert.match(sock.sent[0].text, /^Oi, Ana! Tudo bem em Santos\?\n\n.*PARAR/);
    await step();
    assert.equal(sock.sent.length, 1, 'respeita o intervalo');
    assert.equal((await campaign(id)).espera.motivo, 'intervalo entre envios');
    await assert.rejects(w.op('disparoSalvar', { id, versoes: [{ texto: 'x' }] }), /Pause/);

    await next(); // sem WhatsApp
    await next(); // Bia: áudio e a saída por escrito
    assert.equal(sock.sent[1].ptt, true);
    assert.match(sock.sent[2].text, /PARAR/);
    await next(); // Caio: imagem com legenda
    assert.match(sock.sent[3].caption, /^Veja[^]*PARAR/);
    await next();
    const end = await campaign(id);
    assert.deepEqual([end.status, end.enviados, end.semWhatsapp, end.pendentes], ['concluido', 3, 1, 0]);
    assert.equal((await w.see('disparos', { disparo: id })).aberto.contatos.length, 4);
    assert.equal((await w.see('disparos', { disparo: id, filtro: 'falhas' })).aberto.contatos.length, 1);
    assert.deepEqual((await crm.getLead('principal', ANA)).tags, ['natal']);
    assert.equal((await w.see('conversas')).lista.length, 0, 'quem só recebeu ainda não é uma conversa');
});

test('entregue, lida e respondida aparecem no disparo', async () => {
    const id = (await w.see('disparos')).campanhas[0].id;
    const [ana] = (await w.see('disparos', { disparo: id })).aberto.contatos;
    const { wa_id: waId } = await db.get('SELECT wa_id FROM disparo_contatos WHERE phone = ?', [ana.telefone]);
    await chatHistory.receipt('principal', waId, 3);
    hear(ANA, 'Oi! Quero sim');
    await waitFor(async () => (await campaign(id)).responderam === 1);
    const c = await campaign(id);
    assert.deepEqual([c.entregues, c.lidas, c.responderam], [1, 1, 1]);
    assert.equal(sock.sent.length, 4, 'o dono desligou: o Muse não responde');
    const { lista } = await w.see('conversas', { filtro: 'precisa' });
    assert.deepEqual([lista[0].nome, lista[0].ultima.texto, lista[0].pausado], ['Ana Souza', 'Oi! Quero sim', true], 'a resposta espera o dono');
    hear('5521987654321@s.whatsapp.net', 'oi, é particular');
});

test('com "atender respostas", quem recebeu passa a ser atendido', async () => {
    const id = await create([{ telefone: '5571987654321', nome: 'Lia' }], [{ texto: 'Oi, {nome}!' }]);
    await w.op('disparoSalvar', { id, atender: true });
    await w.op('disparoIniciar', { id, aceitaram: true });
    await next();
    await next();
    const lia = '557187654321@s.whatsapp.net';
    hear(lia, 'quanto custa?');
    await waitFor(async () => (await w.bridge.waiting()).length === 1);
    const text = await w.next();
    assert.match(text, /\[Disparo\]|\[Campanha\]|Oi, Lia!/, 'o Muse vê o que a pessoa recebeu');
    await w.bridge.ignore(w.refOf(text));
});

test('PARAR vale para quem não é atendido, e a pessoa não recebe o próximo', async () => {
    const before = sock.sent.length;
    hear(ANA, 'Parar');
    await waitFor(() => sock.sent.length === before + 1);
    assert.match(sock.sent.at(-1).text, /não receberá mais/);
    const id = await create([{ telefone: '5511987654321', nome: 'Ana' }], [{ texto: 'Olá' }]);
    await w.op('disparoIniciar', { id, aceitaram: true });
    await next();
    assert.equal(sock.sent.length, before + 1);
    assert.equal((await campaign(id)).pulados, 1);
    hear(ANA, 'voltar');
    await waitFor(() => sock.sent.length === before + 2);
    const again = await create([{ telefone: '5511987654321', nome: 'Ana' }], [{ texto: 'Olá' }]);
    await next();
    await w.op('disparoIniciar', { id: again, aceitaram: true });
    await next();
    await next();
    assert.equal((await campaign(again)).enviados, 1);
    // Palavra solta de quem nunca recebeu disparo segue para o atendimento normal.
    const count = sock.sent.length;
    hear('5541987654321@s.whatsapp.net', 'parar');
    await pause(100);
    assert.equal(sock.sent.length, count);
});

test('limite diário, desconexão e falhas seguidas', async () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ telefone: `55619876500${10 + i}` }));
    const id = await create(many, [{ texto: 'Olá' }]);
    await w.op('disparoSalvar', { id, ritmo: { ...pace, limite: 1 } });
    await w.op('disparoIniciar', { id, aceitaram: true });
    await next();
    assert.match((await campaign(id)).espera.motivo, /limite de 1/);
    shop.session.connection.isConnected = false;
    await next();
    assert.match((await campaign(id)).espera.motivo, /desconectado/);
    shop.session.connection.isConnected = true;
    await w.op('disparoPausar', { id });
    await w.op('disparoSalvar', { id, ritmo: pace });
    await w.op('disparoIniciar', { id, aceitaram: true });
    const { sendMessage } = sock;
    sock.sendMessage = async () => { throw new Error('recusado'); };
    for (let i = 0; i < 7; i++) await next();
    sock.sendMessage = sendMessage;
    const stopped = await campaign(id);
    assert.equal(stopped.status, 'pausado');
    assert.equal(stopped.falhas, 5);
    assert.match(stopped.motivo, /falhas seguidas/);
});

test('hora marcada: espera, começa sozinho e pode ser repetido para quem não respondeu', async () => {
    const id = await create([{ telefone: '5561987650080', nome: 'Rui' }], [{ texto: 'Olá, {nome}' }]);
    await assert.rejects(w.op('disparoIniciar', { id, aceitaram: true, em: Date.now() - 60000 }), /ainda não passou/);
    await w.op('disparoIniciar', { id, aceitaram: true, em: Date.now() + 3600000 });
    const before = sock.sent.length;
    await next();
    assert.equal((await campaign(id)).status, 'agendado');
    assert.equal(sock.sent.length, before);
    await db.run('UPDATE disparos SET start_at = ? WHERE id = ?', [Date.now() - 1, id]);
    await next();
    await next();
    assert.equal((await campaign(id)).status, 'concluido');
    const { resultado } = await w.op('disparoRepetir', { id, semResposta: true });
    const copy = await campaign(resultado.disparoCriado);
    assert.deepEqual([copy.status, copy.total, copy.versoes[0].texto], ['rascunho', 1, 'Olá, {nome}']);
    await w.op('disparoExcluir', { id: copy.id });
});

test('usa os contatos do funil por etiqueta', async () => {
    const { resultado } = await w.op('disparoCriar', { nome: 'Etiqueta' });
    await assert.rejects(w.op('disparoDosContatos', { id: resultado.disparoCriado, etiqueta: 'nenhuma' }), /Nenhum contato/);
    await w.op('disparoDosContatos', { id: resultado.disparoCriado, etiqueta: 'natal' });
    assert.equal((await campaign(resultado.disparoCriado)).total, 3);
});

test('não envia arquivos de fora, nem coluna que não existe', async () => {
    const id = await create([{ telefone: '5561987650050' }], [{ texto: 'Olá' }]);
    fs.writeFileSync(path.join(dir, 'segredo.pdf'), 'x');
    await assert.rejects(w.op('disparoSalvar', { id, versoes: [{ arquivo: path.join(dir, 'segredo.pdf') }] }), /pasta|Não posso/);
    await assert.rejects(w.op('disparoSalvar', { id, versoes: [{ texto: 'Oi {empresa}' }] }), /não tem essa coluna/);
});

test('o pedido do dono acorda o Muse, que entrega um rascunho', async () => {
    const id = await create([{ telefone: '5561987650060', nome: 'Davi' }], [{ texto: 'Olá' }]);
    await w.op('disparoPedir', { id, instrucao: 'Grave um áudio de boas-vindas' });
    const call = await w.run('gancho');
    assert.equal(call.codigo, 0);
    assert.match(call.texto, new RegExp(`disparo pedido ${id}`));
    assert.notEqual((await w.run('gancho')).codigo, 0, 'não acorda de novo logo em seguida');
    assert.match((await w.run('disparo', ['pedido', id])).texto, /áudio de boas-vindas/);
    const done = await w.run('disparo', ['mensagens', id], '{"versoes":[{"arquivo":"oi.ogg"}]}');
    assert.equal(done.codigo, 0, done.texto);
    const c = await campaign(id);
    assert.deepEqual([c.status, c.pedido, c.versoes[0].arquivo], ['rascunho', null, 'oi.ogg']);
    const created = await w.run('disparo', ['criar'], JSON.stringify({ nome: 'Do Muse', contatos: [{ telefone: '5561987650061', nome: 'Eva', dados: { cor: 'azul' } }], versoes: [{ texto: 'Oi, {nome}, {cor}' }] }));
    assert.equal(created.codigo, 0, created.texto);
    assert.equal((await campaign(created.texto.match(/Rascunho (\w+)/)[1])).status, 'rascunho', 'só o dono inicia');
});

test('arquivo do computador chega em partes; o teste vai para o próprio número', async () => {
    const envio = '0f0f0f0f-0000-4000-8000-000000000000';
    const bytes = Buffer.from('conteúdo da foto');
    await w.op('arquivo', { envio, nome: 'Minha Foto.PNG', parte: 0, partes: 2, dados: bytes.subarray(0, 6).toString('base64') });
    const { resultado } = await w.op('arquivo', { envio, nome: 'Minha Foto.PNG', parte: 1, partes: 2, dados: bytes.subarray(6).toString('base64') });
    const name = resultado.arquivoEnviado;
    assert.deepEqual(fs.readFileSync(path.join(files.OUTBOX, name)), bytes);
    await assert.rejects(w.op('arquivo', { envio, nome: 'x.sh', parte: 0, partes: 1, dados: '' }), /não é aceito|aceito/);
    const id = await create([{ telefone: '5561987650070', nome: 'Eva' }], [{ texto: 'Oi {nome}', arquivo: name }]);
    await w.op('disparoTeste', { id, versao: 0 });
    assert.equal(sock.sent.at(-1).jid, '5511900000000@s.whatsapp.net');
    assert.match(sock.sent.at(-1).caption, /^Oi Eva/);
    await w.op('disparoExcluir', { id });
    assert.equal(await campaign(id), undefined);
});
