/** Prospecção: só empresas aprovadas pelo dono, uma vez cada, com limite por dia, quem escreve e a saída sempre à vista. */
const { db, incoming, waitFor, createWorld } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const { tick } = require('../services/campaignService');
const { SOCIAL } = require('../services/prospectService');
const suppression = require('../services/suppression');
const crm = require('../services/crmService');

const jid = (n) => `${n}@s.whatsapp.net`;
const ritmo = { intervalo: 120, limite: 3, inicio: '00:00', fim: '23:59' };
const versoes = [{ texto: 'Oi, {nome}! Aqui é da Clínica Sol. Posso explicar nosso convênio para empresas de {cidade}?' }];
let w;
let shop;
let sock;
const see = (ver = {}) => w.see('prospeccao', ver);
const step = async () => {
    await db.run('UPDATE disparo_contatos SET sent_at = sent_at - 300000 WHERE sent_at IS NOT NULL');
    await tick(w.sessionManager);
};
const find = async (nome) => (await see()).lista.find((p) => p.nome === nome);
const hear = (chat, text) => shop.session.connection.onMessages(sock, { type: 'notify', messages: [incoming(chat, text)] });

test.before(async () => {
    w = await createWorld();
    shop = w.open('principal', { audience: 'list', authorized: [], businessName: 'Clínica Sol' });
    ({ sock } = shop);
    sock.onWhatsApp = async (id) => (id.startsWith('5511911111111') ? [] : [{ exists: true, jid: id.replace(/^(55\d{2})9(\d{8})@/, '$1$2@') }]);
});
test.after(() => db.close());

test('o Muse pesquisa e entrega; repetidos, redes sociais e quem pediu para sair ficam de fora', async () => {
    await assert.rejects(w.op('prospeccaoPesquisar', { quantidade: 10 }), /tipo de empresa/);
    await w.op('prospeccaoSalvar', { nicho: 'Academias', regiao: 'Campinas, SP', oferta: 'Convênio de fisioterapia' });
    await crm.ensureContact('principal', jid('551987650002'), 'Já cliente');
    await suppression.add('principal', jid('5519987650003'));
    await w.op('prospeccaoPesquisar', { quantidade: 10 });
    const call = await w.run('gancho');
    const id = call.texto.match(/multbot pedido (\d+)/)[1];
    const { texto } = await w.run('pedido', [id]);
    assert.match(texto, /Academias[\s\S]*Campinas[\s\S]*Convênio de fisioterapia/);
    assert.match(texto, /Não colete em Instagram/);
    const site = 'https://academia.exemplo.com.br/contato';
    const empresas = [
        { nome: 'Academia Um', telefone: '(19) 98765-0001', segmento: 'Academia', cidade: 'Campinas', fonte: site, motivo: 'Tem 300 alunos' },
        { nome: 'Academia Um de novo', telefone: '19 8765-0001', fonte: site },
        { nome: 'Cliente', telefone: '19 98765-0002', fonte: site },
        { nome: 'Saiu', telefone: '19 98765-0003', fonte: site },
        { nome: 'Do Instagram', telefone: '19 98765-0004', fonte: 'https://www.instagram.com/academia' },
        { nome: 'Sem fonte', telefone: '19 98765-0005' },
        { nome: 'Sem número', telefone: '123', fonte: site }
    ];
    const done = await w.run('pedido', [id], JSON.stringify({ empresas }));
    assert.equal(done.codigo, 0, done.texto);
    const screen = await see();
    assert.deepEqual(screen.pesquisa.resultado, { novos: 1, repetidos: 3, semFonte: 2, invalidos: 1 });
    assert.deepEqual([screen.total, screen.lista[0].nome, screen.lista[0].situacao, screen.lista[0].fonte], [1, 'Academia Um', 'novo', site]);
    for (const host of ['instagram.com', 'www.instagram.com', 'm.facebook.com', 'wa.me', 't.me', 'x.com']) assert.ok(SOCIAL.test(host), host);
    for (const host of ['studiox.com', 'fit.com.br', 'academiat.com']) assert.ok(!SOCIAL.test(host), host);
});

test('só liga com mensagem que diz quem escreve e com o risco aceito; o ritmo tem teto', async () => {
    await assert.rejects(w.op('prospeccaoLigar', { valor: true, ciente: true }), /mensagem de abordagem/);
    await assert.rejects(w.op('prospeccaoSalvar', { versoes: [{ texto: 'Oi, quer um convênio?' }] }), /Diga quem está escrevendo/);
    await assert.rejects(w.op('prospeccaoSalvar', { versoes: [{ texto: 'Aqui é da Clínica Sol, com (sua oferta).' }] }), /Troque/);
    await w.op('prospeccaoSalvar', { versoes, ritmo: { ...ritmo, limite: 500, intervalo: 1 } });
    const { ritmo: saved } = await see();
    assert.deepEqual([saved.limite, saved.intervalo, saved.domingo], [30, 120, false]);
    await w.op('prospeccaoSalvar', { ritmo });
    await assert.rejects(w.op('prospeccaoLigar', { valor: true }), /Confirme/);
    await w.op('prospeccaoLigar', { valor: true, ciente: true });
    assert.equal((await see()).ligada, true);
    assert.equal((await w.see('disparos')).campanhas.length, 0, 'não aparece entre os disparos');
});

test('sem aprovação nada sai; aprovada, sai uma vez, com nome, cidade e PARAR', async () => {
    await step();
    assert.equal(sock.sent.length, 0);
    assert.match((await see()).espera.motivo, /nenhuma empresa aprovada/);
    const { id } = await find('Academia Um');
    await w.op('prospectosAcao', { ids: [id], acao: 'aprovar' });
    assert.equal((await find('Academia Um')).situacao, 'aprovado');
    await w.op('prospectosAcao', { ids: [id], acao: 'voltar' });
    await step();
    assert.equal(sock.sent.length, 0, 'saiu da fila');
    await w.op('prospectosAcao', { ids: [id], acao: 'aprovar' });
    await step();
    assert.equal(sock.sent.length, 1);
    assert.match(sock.sent[0].text, /^Oi, Academia Um! Aqui é da Clínica Sol.*Campinas\?\n\n.*PARAR/s);
    await step();
    assert.equal(sock.sent.length, 1, 'uma vez só');
    assert.equal((await find('Academia Um')).situacao, 'abordado');
    await assert.rejects(w.op('prospectosAcao', { ids: [id], acao: 'aprovar' }), /já foram abordadas/);
});

test('quem responde é atendido pelo Muse, que sabe que nós escrevemos primeiro', async () => {
    const chat = jid('551987650001');
    await hear(chat, 'Oi, de onde pegaram meu número?');
    const text = await waitFor(() => w.next());
    assert.match(text, /PROSPECÇÃO: nós escrevemos primeiro/);
    assert.match(text, /academia\.exemplo\.com\.br\/contato/);
    assert.equal((await find('Academia Um')).situacao, 'respondeu');
    await crm.updateLead('principal', chat, { temperature: 'hot' });
    assert.equal((await find('Academia Um')).situacao, 'interessado');
    await hear(chat, 'parar');
    assert.equal((await find('Academia Um')).situacao, 'nao_quer');
    assert.match(sock.sent.at(-1).text, /não receberá mais/);
});

test('cadastro pelo dono, limite por dia e número sem WhatsApp', async () => {
    await assert.rejects(w.op('prospectoNovo', { nome: 'X', telefone: '12' }), /telefone com DDD/);
    for (const [i, telefone] of ['19987650011', '11911111111', '19987650012', '19987650013'].entries()) await w.op('prospectoNovo', { nome: `Loja ${i}`, telefone, cidade: 'Campinas', fonte: '@loja no Instagram' });
    await assert.rejects(w.op('prospectoNovo', { nome: 'Loja 0', telefone: '19987650011' }), /já está na lista/);
    const novos = (await see({ filtro: 'novo' })).lista;
    assert.deepEqual([novos.length, novos[0].de], [4, 'dono']);
    await w.op('prospectosAcao', { ids: novos.map((p) => p.id), acao: 'aprovar' });
    const before = sock.sent.length;
    for (let i = 0; i < 6; i++) await step();
    // Um já saiu hoje; o limite é três.
    assert.equal(sock.sent.length, before + 2);
    const screen = await see();
    assert.match(screen.espera.motivo, /limite de 3/);
    assert.equal(screen.numeros.sem_whatsapp, 1);
    assert.equal(screen.numeros.aprovado, 1);
});

test('a prospecção não segura um disparo do dono, nem ele a conta dela', async () => {
    const { resultado } = await w.op('disparoCriar', { nome: 'Clientes' });
    const id = resultado.disparoCriado;
    await w.op('disparoContatos', { id, inicio: true, colunas: [], contatos: [{ telefone: '5561987650001', nome: 'Rui' }] });
    await w.op('disparoSalvar', { id, versoes: [{ texto: 'Olá, {nome}' }], ritmo: { intervalo: 20, limite: 1, inicio: '00:00', fim: '23:59', domingo: true } });
    await w.op('disparoIniciar', { id, aceitaram: true });
    await step();
    assert.match(sock.sent.at(-1).text, /^Olá, Rui/);
    await assert.rejects(w.op('disparoIniciar', { id: 'prospeccao-principal', aceitaram: true }), /não encontrado/);
});

test('descartar, apagar e exportar', async () => {
    await w.op('prospectoNovo', { nome: '=Loja fórmula', telefone: '19987650021' });
    await w.op('prospectoNovo', { nome: 'Some', telefone: '19987650022' });
    await w.op('prospectosAcao', { ids: [(await find('Some')).id], acao: 'apagar' });
    assert.equal(await find('Some'), undefined);
    await assert.rejects(w.op('prospectoNovo', { nome: 'Some', telefone: '19987650022' }), /pediu para não receber/);
    await w.op('prospectosAcao', { ids: [(await find('=Loja fórmula')).id], acao: 'descartar' });
    assert.equal((await see({ filtro: 'descartado' })).total, 1);
    assert.equal((await see({ busca: 'formula' })).total, 1);
    const { resultado } = await w.op('prospectosExportar');
    assert.match(resultado.conteudo, /'=Loja fórmula;5519987650021;;;Descartada/);
    await w.op('contatoApagar', { chat: jid('551987650001') });
    assert.equal(await find('Academia Um'), undefined, 'apagar o contato apaga também da prospecção');
    await w.op('prospeccaoLigar', { valor: false });
    assert.equal((await see()).ligada, false);
});
