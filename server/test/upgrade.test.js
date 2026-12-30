/** Atualizar por cima de uma instalação antiga: nada do dono se perde, e a cópia de antes fica guardada. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const test = require('node:test');
const assert = require('node:assert/strict');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'multbot-antigo-'));
const old = new DatabaseSync(path.join(dir, 'database.sqlite'));
old.exec('PRAGMA foreign_keys = OFF');
old.exec(fs.readFileSync(path.join(__dirname, 'fixtures', 'banco-4.1.sql'), 'utf8'));
old.close();
process.env.USER_DATA_PATH = dir;
process.env.TZ = 'America/Sao_Paulo';
process.env.MULTBOT_ENVIOS = path.join(dir, 'envios');
console.log = () => {};
require('../services/baileys/connection').prototype.start = async function () {};

const MARIA = '5511987654321@s.whatsapp.net';

test('abre o banco da versão 4.1 com conversas, funil, disparos e jeito de atender no lugar', async (t) => {
    const db = require('../db/database');
    await db.ready;
    t.after(() => db.close());
    const { createApp } = require('../index');
    const crm = require('../services/crmService');
    const { sessionManager, panel } = createApp();
    await require('../services/owner').ensureOwner();
    await sessionManager.initialize();
    t.after(() => sessionManager.stopAll());
    await crm.repairStages('principal');
    const see = async (tela, ver = {}) => panel.run('estado', { ver: { tela, ...ver } });

    const { dados: muse } = await see('muse');
    const { config } = muse;
    assert.deepEqual(
        [config.ownerName, config.systemPrompt, config.signature, config.tone, config.length, config.replyMode, config.voice.name, config.authorized],
        ['Ana', 'Atenda por {DONO}.', 'Bia', 'Direto.', 'curta', 'espelhar', 'Voz A', ['5511987654321']]
    );
    assert.deepEqual(muse.perguntas.map((q) => q.resposta), ['Sim, todos.']);
    assert.deepEqual(muse.produtos.map((p) => [p.nome, p.preco]), [['Corte', 80]]);

    const { dados: chats } = await see('conversas', { conversa: MARIA });
    assert.deepEqual(chats.aberta.mensagens.map((m) => m.texto), ['Oi, tem horário?', 'Tem sim!']);
    assert.deepEqual([chats.aberta.nome, chats.aberta.etiquetas, chats.aberta.etapa, chats.aberta.notas[0].texto], ['Maria', ['vip'], 'interested_principal', 'Prefere manhã']);

    const { etapas } = await see('inicio');
    assert.deepEqual(etapas.map((e) => [e.nome, e.tipo]), [['Novos Contatos', 'aberta'], ['Interessados', 'aberta'], ['Em Negociação', 'aberta'], ['Fechado/Pago', 'ganho']]);
    const { dados: automations } = await see('automacoes');
    assert.deepEqual([automations.sequencias[0].name, automations.sequencias[0].steps.length], ['Volta', 1]);
    const { dados: campaigns } = await see('disparos', { disparo: 'abc12345' });
    assert.deepEqual([campaigns.campanhas[0].nome, campaigns.campanhas[0].status, campaigns.campanhas[0].atender, campaigns.aberto.contatos[0].nome], ['Natal', 'pausado', false, 'Maria']);
    for (const tela of ['contatos', 'funil', 'agenda', 'relatorios', 'ajustes']) assert.ok((await see(tela)).dados, tela);

    const copy = path.join(dir, 'backups', 'antes-da-versao-5.sqlite');
    assert.ok(fs.existsSync(copy), 'guarda o banco como estava');
    const before = new DatabaseSync(copy, { readOnly: true });
    assert.equal(before.prepare('SELECT COUNT(*) AS n FROM messages').get().n, 2);
    before.close();
    const { reopened } = await db.get('SELECT COUNT(*) AS reopened FROM leads');
    assert.equal(reopened, 1);
});
