/** O painel: cada tela traz o que mostra, cada botão faz o que diz, e nada muda sem motivo. */
const { db, say, waitFor, pause, createWorld } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const crm = require('../services/crmService');

let w;
let shop;
const HOUR = 3600000;
const b64 = (text) => Buffer.from(text).toString('base64');
const upload = (nome, text, destino) => w.op('arquivo', { envio: '0f0f0f0f-0000-4000-8000-0000000000aa', nome, parte: 0, partes: 1, dados: b64(text), destino });

test.before(async () => {
    w = await createWorld();
    shop = w.open('principal', { crmActive: true });
});
test.after(() => db.close());

test('sem mudança a resposta é só "igual"; qualquer mudança aparece', async () => {
    const first = await w.op('estado', { ver: { tela: 'inicio' } });
    assert.deepEqual(await w.op('estado', { ver: { tela: 'inicio', tenho: first.sinal } }), { igual: true, sinal: first.sinal });
    await w.op('configurar', { businessName: 'Studio Ana' });
    const second = await w.op('estado', { ver: { tela: 'inicio', tenho: first.sinal } });
    assert.equal(second.marca.nome, 'Studio Ana');
    assert.ok(!(await w.op('estado', { ver: { tela: 'funil', tenho: second.sinal } })).igual, 'outra tela, outro conteúdo');
    await assert.rejects(w.op('constructor'), /desconhecida/);
    await assert.rejects(w.op('__proto__'), /desconhecida/);
});

test('começar por um modelo prepara instruções, etapas, respostas e agenda, sem apagar o que o dono escreveu', async () => {
    await w.op('comecar', { modelo: 'beleza', negocio: 'Studio Ana', dono: 'Ana', sobre: 'Rua das Flores, 10.' });
    const state = await w.op('estado', { ver: { tela: 'muse' } });
    assert.equal(state.modelo, 'beleza');
    assert.ok(state.agendaLigada);
    assert.ok(state.rapidas.length >= 2);
    assert.equal(state.dados.config.knowledgeText, 'Rua das Flores, 10.');
    assert.match(state.dados.config.systemPrompt, /\{NEGOCIO\}/);
    assert.equal(state.dados.config.signature, 'Studio Ana');
    const stages = state.etapas.map((e) => e.nome);
    await w.op('configurar', { systemPrompt: 'Texto que o dono escreveu.' });
    await w.op('comecar', { modelo: 'comida' });
    const after = await w.see('muse');
    assert.equal(after.config.systemPrompt, 'Texto que o dono escreveu.');
    assert.notDeepEqual((await w.op('estado')).etapas.map((e) => e.nome), stages);
    await w.op('comecar', { modelo: 'beleza', trocarTudo: true });
    assert.notEqual((await w.see('muse')).config.systemPrompt, 'Texto que o dono escreveu.');
});

test('o Muse monta o atendimento; só vale o que o dono aplicar', async () => {
    await assert.rejects(w.op('montar', { texto: 'loja' }), /Conte um pouco mais/);
    await w.op('montar', { texto: 'Sou cabeleireira em Santos, site exemplo.com, corte 80 reais' });
    const call = await w.run('gancho');
    assert.match(call.texto, /multbot pedido (\d+)/);
    const id = call.texto.match(/multbot pedido (\d+)/)[1];
    assert.match((await w.run('pedido', [id])).texto, /cabeleireira em Santos/);
    assert.equal((await w.run('pedido', [id], '{"nome": ')).codigo, 1, 'JSON quebrado é recusado com explicação');
    const proposal = { nome: 'Studio Ana', sobre: 'Salão em Santos.', instrucoes: 'Pergunte o serviço.', perguntas: [{ pergunta: 'Aceita cartão?', resposta: 'Sim.' }], produtos: [{ nome: 'Corte', preco: 80 }], duvidas: ['Horário?'], intruso: 'x' };
    assert.equal((await w.run('pedido', [id], JSON.stringify(proposal))).codigo, 0);
    const { montagem } = await w.see('muse');
    assert.equal(montagem.status, 'pronto');
    assert.equal(montagem.resultado.intruso, undefined);
    assert.equal((await w.see('muse')).produtos.length, 0, 'nada vale antes de aplicar');
    await w.op('propostaAplicar', { id: montagem.id, escolhas: { nome: 'Studio Ana', produtos: proposal.produtos, perguntas: proposal.perguntas } });
    const after = await w.see('muse');
    assert.deepEqual(after.produtos.map((p) => [p.nome, p.preco]), [['Corte', 80]]);
    assert.ok(after.perguntas.some((q) => q.resposta === 'Sim.'));
    assert.notEqual(after.config.knowledgeText, 'Salão em Santos.', 'o que ele não escolheu fica de fora');
});

test('conversas: lista, filtros, busca sem acento, não lidas e anotações', async () => {
    const [ana, joao] = [w.newChat(), w.newChat()];
    await crm.trackInteraction('principal', ana, 'Ana Conceição');
    await crm.trackInteraction('principal', joao, 'João');
    await say('principal', ana, 'user', 'Tem horário na sexta?', Date.now() - 5000);
    await say('principal', joao, 'user', 'Oi', Date.now() - 60000);
    await db.run("UPDATE leads SET last_message_from = 'user'");
    let list = await w.see('conversas');
    assert.deepEqual(list.lista.map((c) => [c.nome, c.naoLidas]), [['Ana Conceição', 1], ['João', 1]]);
    const open = (await w.see('conversas', { conversa: ana })).aberta;
    assert.equal(open.mensagens[0].texto, 'Tem horário na sexta?');
    list = await w.see('conversas', { filtro: 'naoLidas' });
    assert.deepEqual(list.lista.map((c) => c.nome), ['João'], 'abrir a conversa é ler');
    await w.op('lida', { chat: ana, valor: false });
    assert.equal((await w.see('conversas', { filtro: 'naoLidas' })).lista.length, 2);
    assert.deepEqual((await w.see('conversas', { busca: 'conceicao' })).lista.map((c) => c.nome), ['Ana Conceição']);
    assert.deepEqual((await w.see('conversas', { busca: 'HORARIO na' })).lista.map((c) => c.nome), ['Ana Conceição']);
    assert.equal((await w.see('conversas', { busca: '100%_' })).lista.length, 0, 'curingas são texto comum');
    const found = (await w.op('buscar', { texto: 'joao' })).resultado;
    assert.equal(found.contatos[0].nome, 'João');

    await w.op('enviar', { chat: ana, texto: 'Temos sim!' });
    assert.equal(shop.sock.sent.at(-1).text, 'Temos sim!');
    await w.op('nota', { chat: ana, texto: 'Prefere sexta' });
    await w.op('tarefa', { chat: ana, titulo: 'Confirmar sexta', para: Date.now() + HOUR });
    await w.op('agendarMensagem', { chat: ana, tipo: 'texto', texto: 'Até amanhã!', para: Date.now() + 24 * HOUR });
    await w.op('etiqueta', { chat: ana, etiqueta: 'vip' });
    await w.op('contatoSalvar', { chat: ana, email: 'ana@exemplo.com', valor: '1.500,00', interesse: 'hot' });
    await assert.rejects(w.op('contatoSalvar', { chat: ana, email: 'ana' }), /e-mail/);
    const { aberta } = await w.see('conversas', { conversa: ana });
    assert.equal(aberta.pausado, true, 'o dono respondeu: o Muse sai por um tempo');
    assert.ok(aberta.ate > Date.now());
    assert.deepEqual([aberta.notas.length, aberta.tarefas.length, aberta.agendadas.length, aberta.etiquetas, aberta.valor, aberta.interesse], [1, 1, 1, ['vip'], 1500, 'hot']);
    assert.equal(aberta.mensagens.at(-1).de, 'dono');
    await w.op('agendadaCancelar', { id: aberta.agendadas[0].id });
    await w.op('tarefaConcluir', { id: aberta.tarefas[0].id });
    await w.op('notaExcluir', { chat: ana, id: aberta.notas[0].id });
    const done = (await w.see('conversas', { conversa: ana })).aberta;
    assert.deepEqual([done.notas.length, done.tarefas.length, done.agendadas.length], [0, 0, 0]);
});

test('mensagens antigas vêm em páginas', async () => {
    const chat = w.newChat();
    await crm.trackInteraction('principal', chat, 'Longa');
    await db.run("UPDATE leads SET last_message_from = 'user' WHERE chat_id = ?", [chat]);
    for (let i = 0; i < 75; i++) await say('principal', chat, 'user', `m${i}`, Date.now() - (75 - i) * 1000);
    const { aberta } = await w.see('conversas', { conversa: chat });
    assert.deepEqual([aberta.mensagens.length, aberta.temMais, aberta.mensagens.at(-1).texto], [60, true, 'm74']);
    const older = (await w.see('conversas', { conversa: chat, antes: aberta.mensagens[0].id })).aberta;
    assert.deepEqual([older.mensagens.length, older.temMais, older.mensagens[0].texto, older.mensagens.at(-1).texto], [15, false, 'm0', 'm14']);
});

test('contatos: novo, importar, ação em lote, exportar e apagar', async () => {
    const { resultado } = await w.op('contatoNovo', { telefone: '(11) 98888-7777', nome: 'Rita', etiqueta: 'vip' });
    assert.equal(resultado.chat, '5511988887777@s.whatsapp.net');
    const twice = await w.op('contatoNovo', { telefone: '11 8888-7777', nome: 'Rita Lima' });
    assert.equal(twice.resultado.chat, resultado.chat, 'sem o nono dígito, é a mesma pessoa');
    const imported = await w.op('contatosImportar', { etiqueta: 'feira', contatos: [{ telefone: '21 97777-6666', nome: 'Zé', email: 'ze@exemplo.com' }, { telefone: '11988887777', nome: '' }, { telefone: '12' }] });
    assert.deepEqual(imported.resultado, { novos: 1, atualizados: 1, ignorados: 1 });
    const fair = await w.see('contatos', { etiqueta: 'feira' });
    assert.equal(fair.total, 2);
    assert.ok(fair.lista.some((c) => c.nome === 'Rita Lima'), 'importar sem nome não apaga o nome');
    const [, second] = (await w.op('estado')).etapas;
    await w.op('contatosAcao', { chats: fair.lista.map((c) => c.chat), acao: 'etapa', valor: second.id });
    assert.equal((await w.see('contatos', { etapa: second.id })).total, 2);
    await assert.rejects(w.op('contatosAcao', { chats: [resultado.chat], acao: 'toString' }), /desconhecida/);
    await w.op('contatoSalvar', { chat: resultado.chat, nome: '=HYPERLINK("x")' });
    const { resultado: csv } = await w.op('contatosExportar', { etiqueta: 'feira' });
    assert.match(csv.conteudo, /"'=HYPERLINK\(""x""\)"/, 'fórmula vira texto');
    assert.equal(csv.conteudo.split('\r\n').length, 3);
    assert.match((await w.op('contatoDados', { chat: resultado.chat })).resultado.conteudo, /5511988887777/);
    await w.op('contatoApagar', { chat: resultado.chat });
    assert.equal((await w.see('contatos', { etiqueta: 'feira' })).total, 1);
});

test('etiquetas com cor: renomear e excluir valem para todos', async () => {
    await w.op('etiquetaSalvar', { nome: 'feira', novo: 'evento', cor: 3 });
    let tags = (await w.op('estado')).etiquetas;
    assert.deepEqual(tags.find((t) => t.nome === 'evento'), { nome: 'evento', total: 1, cor: 3 });
    await w.op('etiquetaSalvar', { nome: 'futura', novo: 'futura', cor: 1 });
    assert.deepEqual((await w.op('estado')).etiquetas.find((t) => t.nome === 'futura'), { nome: 'futura', total: 0, cor: 1 }, 'aparece antes de ter contatos');
    await w.op('etiquetaExcluir', { nome: 'evento' });
    tags = (await w.op('estado')).etiquetas;
    assert.ok(!tags.some((t) => t.nome === 'evento'));
});

test('funil soma o valor das etapas e guarda a venda no relatório', async () => {
    const chat = w.newChat();
    await crm.trackInteraction('principal', chat, 'Compra');
    const { etapas } = await w.op('estado');
    const won = etapas.find((e) => e.tipo === 'ganho');
    await w.op('contatoSalvar', { chat, valor: 200 });
    await w.op('etapa', { chat, etapa: won.id });
    const column = (await w.see('funil')).etapas.find((e) => e.id === won.id);
    assert.deepEqual([column.total, column.soma], [1, 200]);
    await assert.rejects(w.op('etapa', { chat, etapa: 'inexistente' }), /não existe/);
    const report = await w.see('relatorios', { dias: 7 });
    assert.ok(JSON.stringify(report).includes('200'));
    assert.match((await w.op('relatorioCsv', { dias: 7 })).resultado.conteudo, /;/);
    await w.op('etapas', { lista: etapas.map((e, i) => ({ ...e, nome: i ? e.nome : 'Chegou agora' })) });
    assert.equal((await w.op('estado')).etapas[0].nome, 'Chegou agora');
});

test('agenda: semana, conflito, situação e expediente', async () => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(10, 0, 0, 0);
    const base = { nome: 'Bia', telefone: '11 97777-0000', servico: 'Corte', inicio: tomorrow.getTime(), duracao: 45 };
    await w.op('compromissoSalvar', base);
    await assert.rejects(w.op('compromissoSalvar', { ...base, nome: 'Outra', inicio: base.inicio + 15 * 60000 }), /ocupado|horário/i);
    const week = await w.see('agenda', { semana: base.inicio });
    assert.equal(week.compromissos.length, 1);
    const [item] = week.compromissos;
    assert.equal(item.fim - item.inicio, 45 * 60000);
    await w.op('compromissoSalvar', { ...base, id: item.id, servico: 'Escova' });
    await w.op('compromissoSituacao', { id: item.id, situacao: 'done' });
    const [after] = (await w.see('agenda', { semana: base.inicio })).compromissos;
    assert.deepEqual([after.servico, after.situacao], ['Escova', 'done']);
    await w.op('expediente', { dias: [{ dia: 1, inicio: '09:00', fim: '12:00', aberto: true }, { dia: 1, inicio: '14:00', fim: '18:00', aberto: true }], duracao: 45 });
    assert.equal((await w.see('agenda')).duracao, 45);
    assert.equal((await w.see('agenda')).expediente.length, 2, 'dois turnos no mesmo dia');
});

test('conhecimento, biblioteca, produtos e respostas rápidas', async () => {
    await upload('regras.md', 'Trocas em até 7 dias.', 'conhecimento');
    await upload('tabela.pdf', '%PDF-1.4 vazio', 'conhecimento').then(() => assert.fail('PDF quebrado passou'), (err) => assert.ok(err.status === 400, err.message));
    await upload('catalogo.pdf', '%PDF', 'biblioteca');
    let muse = await w.see('muse');
    assert.deepEqual(muse.conhecimento.documentos.map((d) => d.nome), ['regras.md']);
    assert.deepEqual(muse.conhecimento.biblioteca, ['catalogo.pdf']);
    await w.op('conhecimentoExcluir', { nome: 'regras.md' });
    await w.op('bibliotecaExcluir', { nome: 'catalogo.pdf' });

    const imported = await w.op('produtosImportar', { produtos: [{ nome: 'Corte', preco: '85,00' }, { nome: 'Barba', preco: 40, categoria: 'Homem' }, { nome: 'Sem preço' }] });
    assert.deepEqual(imported.resultado, { importados: 2, ignorados: 1 });
    muse = await w.see('muse');
    assert.deepEqual(muse.produtos.map((p) => [p.nome, p.preco]).sort(), [['Barba', 40], ['Corte', 85]], 'nome repetido atualiza o preço');
    assert.equal(muse.conhecimento.documentos.length + muse.conhecimento.biblioteca.length, 0);
    await w.op('produtoSalvar', { id: muse.produtos[0].id, disponivel: false });
    await w.op('produtoExcluir', { id: muse.produtos[1].id });
    assert.deepEqual((await w.see('muse')).produtos.map((p) => p.disponivel), [false]);

    await w.op('rapidaSalvar', { titulo: 'pix', texto: 'Chave PIX: 123' });
    const reply = (await w.op('estado')).rapidas.find((r) => r.titulo === 'pix');
    await w.op('rapidaSalvar', { id: reply.id, titulo: 'pix', texto: 'Chave nova' });
    await w.op('rapidaUsada', { id: reply.id });
    assert.deepEqual((await w.op('estado')).rapidas.find((r) => r.id === reply.id), { id: reply.id, titulo: 'pix', texto: 'Chave nova', usos: 1 });
    await w.op('rapidaExcluir', { id: reply.id });
    assert.ok(!(await w.op('estado')).rapidas.some((r) => r.id === reply.id));
});

test('automações, sequências e links pelo painel', async () => {
    const { resultado } = await w.op('regraSalvar', { regra: { name: 'Boas-vindas', trigger_type: 'new_lead', conditions: [], cooldown_hours: 24, actions: [{ type: 'add_tag', value: 'novo' }] } });
    await w.op('regraLigar', { id: resultado.id, valor: true });
    const sequence = await w.op('sequenciaSalvar', { nome: 'Pós-venda', gatilho: 'manual', mensagens: [{ texto: 'Tudo certo?', espera: 3600 }] });
    await w.op('sequenciaLigar', { id: sequence.resultado.id, valor: true });
    await w.op('linkSalvar', { nome: 'Cartão', mensagem: 'Oi! Vi seu cartão', etiqueta: 'cartao' });
    const screen = await w.see('automacoes');
    assert.deepEqual([screen.regras[0].is_active, screen.sequencias.length, screen.links.length], [1, 1, 1]);
    assert.equal(screen.telefone, '5511900000000');
    const qr = await w.op('linkQr', { id: screen.links[0].id });
    assert.match(qr.resultado.conteudo, /^data:image\/png;base64,/);
    assert.equal(qr.resultado.nome, 'https://wa.me/5511900000000?text=Oi!%20Vi%20seu%20cart%C3%A3o');
    const chat = w.newChat();
    await w.receive(shop, chat, 'oi');
    await waitFor(async () => (await crm.getLead('principal', chat)).tags.includes('novo'));
    await w.op('sequenciaInscrever', { chat, id: sequence.resultado.id });
    assert.equal((await w.see('conversas', { conversa: chat })).aberta.sequencias[0].nome, 'Pós-venda');
    await w.op('sequenciaTirar', { chat, id: sequence.resultado.id });
    assert.deepEqual((await w.see('conversas', { conversa: chat })).aberta.sequencias, []);
    await w.op('regraExcluir', { id: resultado.id });
    await w.op('sequenciaExcluir', { id: sequence.resultado.id });
    await w.op('linkExcluir', { id: screen.links[0].id });
    await db.run('DELETE FROM agent_queue');
});

test('avisos somem quando lidos, e a cópia de segurança pode ser feita na hora', async () => {
    const notifications = require('../services/notificationService');
    await notifications.create('principal', 'system', 'Teste');
    const { avisos } = await w.op('estado');
    await w.op('avisoLido', { id: avisos[0].id });
    assert.ok(!(await w.op('estado')).avisos.some((a) => a.id === avisos[0].id));
    await w.op('avisoLido', {});
    assert.equal((await w.op('estado')).avisos.length, 0);
    await w.op('copiaAgora');
    const settings = await w.see('ajustes');
    assert.ok(settings.copias.length >= 1);
    assert.ok(settings.saude.banco > 0);
    assert.deepEqual(settings.saude.vigilia, { plantao: null, ativo: false, paradas: 0, parado: 0 });
    await w.run('plantao', ['inicio']);
    assert.equal((await w.see('ajustes')).saude.vigilia.ativo, true);
    assert.ok(!JSON.stringify(settings).includes(w.bridge.main().config.apiExternalKey), 'a chave não vai para a tela');
});

test('leva a configuração para outra instalação sem contatos, chaves nem números', async () => {
    await w.op('configurar', { efipay_pix_key: 'segredo@pix', authorized: '11 91234-5678', tone: 'Alegre' });
    const { resultado } = await w.op('configuracaoExportar');
    assert.doesNotMatch(resultado.conteudo, /segredo@pix|91234|sk-/);
    await w.op('configurar', { tone: 'Outro' });
    await w.op('configuracaoImportar', { dados: JSON.parse(resultado.conteudo) });
    assert.equal((await w.see('muse')).config.tone, 'Alegre');
    await assert.rejects(w.op('configuracaoImportar', { dados: { config: {} } }), /não é uma configuração/);
});

test('o dono pelo próprio WhatsApp: resumo, pausar e ligar; o resto não é lido', async () => {
    const owner = require('../services/ownerService');
    const handle = (text) => owner.handle(w.sessionManager, 'principal', text);
    assert.equal(await handle('comprar pão'), false);
    await handle('resumo');
    assert.match(shop.sock.sent.at(-1).text, /Resumo de hoje/);
    assert.equal(shop.sock.sent.at(-1).jid, '5511900000000@s.whatsapp.net');
    await handle('pausar 2h');
    assert.equal((await w.op('estado')).muse.respondendo, false);
    await handle('Ligar');
    assert.equal((await w.op('estado')).muse.respondendo, true);
    await w.op('configurar', { summary: { enabled: true, time: '00:00' } });
    const count = shop.sock.sent.length;
    const morning = new Date().setHours(1, 0, 0, 0);
    for (let i = 0; i < 2; i++) await owner.sendDue(w.sessionManager, morning);
    assert.equal(shop.sock.sent.length, count + 1, 'uma vez por dia');
    await pause(1);
});

test('início: a onda do dia, quem precisa e a comparação com ontem', async () => {
    const start = await w.see('inicio');
    assert.ok(start.dia);
    assert.ok(start.hoje.conversas >= 1);
    assert.ok(Array.isArray(start.precisa));
    assert.ok(start.hoje && start.ontem);
});
