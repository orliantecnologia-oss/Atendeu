const { db, dir } = require('./helpers');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { parseResponse } = require('../services/ai/commands');
const { staticPixPayload, crc16 } = require('../utils/pix');
const { assertSafeUrl, isPrivateAddress } = require('../utils/netGuard');
const { fill, variablesIn } = require('../utils/fill');
const { normalizeSettings, isOn } = require('../utils/schedule');
const { SCORE } = require('../services/ratingService');
const knowledge = require('../services/knowledgeBase');

after(async () => {
    await db.ready;
    await db.close();
});

test('comandos com sublinhado são reconhecidos e somem do texto', () => {
    const { text, commands } = parseResponse('Adicionei!\n[[ADD_CART: id=p_1, qty=2]]\n[[CONFIRM_ORDER: address=Rua A, 10, Centro, payment=pix]] [[CANCEL_ORDER]]');
    assert.equal(text, 'Adicionei!');
    assert.deepEqual(commands, [
        { name: 'ADD_CART', params: { id: 'p_1', qty: '2' } },
        { name: 'CONFIRM_ORDER', params: { address: 'Rua A, 10, Centro', payment: 'pix' } },
        { name: 'CANCEL_ORDER', params: {} }
    ]);
});

test('aceita o formato posicional, ignora comando desconhecido e corta comando incompleto', () => {
    const { text, commands } = parseResponse('Ok **Ana**, veja [site](https://a.com)\n[[AGENDAR: 2027-01-05, 14:00, Ana]] [[APAGAR_TUDO: x=1]] [[MOVE_LEAD: col');
    assert.equal(text, 'Ok Ana, veja site: https://a.com');
    assert.deepEqual(commands, [{ name: 'AGENDAR', params: { data: '2027-01-05', hora: '14:00', nome: 'Ana' } }]);
});

test('PIX estático segue o padrão BR Code', () => {
    assert.equal(crc16('123456789'), '29B1'); // vetor oficial do CRC-16/CCITT-FALSE
    const code = staticPixPayload({ key: 'loja@exemplo.com', amount: 49.9, name: 'Padaria São João', city: 'Niterói' });
    assert.match(code, /^00020126\d{2}0014br\.gov\.bcb\.pix0116loja@exemplo\.com/);
    assert.match(code, /540549\.905802BR5916Padaria Sao Joao6007Niteroi/);
    assert.equal(code.slice(-4), crc16(code.slice(0, -4)));
});

test('URLs internas e arquivos locais são bloqueados', async () => {
    for (const url of ['file:///etc/passwd', 'C:/segredo.txt', 'http://127.0.0.1/x', 'http://169.254.169.254/', 'http://[::1]/', 'http://[::ffff:10.0.0.1]/', 'http://localhost/']) {
        await assert.rejects(assertSafeUrl(url), undefined, url);
    }
    assert.equal(await assertSafeUrl('https://8.8.8.8/hook'), 'https://8.8.8.8/hook');
    assert.equal(isPrivateAddress('192.168.0.5'), true);
});

test('variáveis nas mensagens: sem valor, somem sem deixar buraco', () => {
    const contact = { phone: '5511987654321', name: 'Ana Souza', vars: { cidade: 'Santos' } };
    assert.equal(fill('Oi, {primeiro_nome}! {Cidade}', contact), 'Oi, Ana! Santos');
    assert.equal(fill('Oi {nome}!', { ...contact, name: '' }), 'Oi!');
    assert.equal(fill('Oi {nome}!', { ...contact, name: '+55 11 98765-4321' }), 'Oi!', 'telefone não é nome');
    assert.deepEqual(variablesIn('{Nome} {data da compra}'), ['nome', 'data_da_compra']);
});

test('a nota da avaliação é reconhecida sem confundir com pedido', () => {
    for (const text of ['5', 'nota 4', 'Nota: 3', '5 estrelas', '5, ótimo atendimento!', '4 muito bom', '1 péssimo']) assert.ok(SCORE.test(text), text);
    for (const text of ['2 pizzas', '3 da tarde', '5 minutos', '10', '6', 'quero 2', '4x sem juros']) assert.ok(!SCORE.test(text), text);
});

test('configuração inválida é recusada com explicação, e a pausa com hora marcada vence sozinha', () => {
    assert.throws(() => normalizeSettings({ reminders: { enabled: true, text: '' } }), /texto do lembrete/);
    assert.equal(normalizeSettings({ replyMode: 'x' }).replyMode, 'texto');
    const now = Date.now();
    assert.equal(isOn({ active: true }, now), true);
    assert.equal(isOn({ active: false }, now), false);
    assert.equal(isOn({ active: true, pausedUntil: now + 1000 }, now), false);
    assert.equal(isOn({ active: true, pausedUntil: now - 1000 }, now), true);
});

test('base de conhecimento lista .txt, ignora acento, acha o trecho certo e não sai da pasta', async () => {
    const add = (name, text) => knowledge.addDocument('s1', { name, buffer: Buffer.from(text) });
    await add('políticas.txt', 'Entregamos em todo o Rio.\n\nHorários de funcionamento: segunda a sexta, 9h às 18h.\n\nTrocas em até 7 dias.');
    await add('../../fora.txt', 'conteudo');
    assert.deepEqual(knowledge.getDocuments('s1').map((d) => d.name).sort(), ['fora.txt', 'políticas.txt']);
    assert.equal(fs.existsSync(path.join(dir, 'storage', 'fora.txt')), false);
    assert.match(knowledge.getRelevantContext('s1', 'qual o horario de voces?'), /9h às 18h/);
    assert.equal(knowledge.getRelevantContext('s1', 'xyz'), '');
    knowledge.deleteDocument('s1', 'políticas.txt');
    assert.equal(knowledge.getRelevantContext('s1', 'horario'), '');
    assert.throws(() => knowledge.getSessionDir('../x'));
});

test('lê PDF', async () => {
    const stream = 'BT /F1 18 Tf 50 700 Td (Garantia de doze meses) Tj ET';
    const objects = [
        '<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>',
        '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
        `<</Length ${stream.length}>>stream\n${stream}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'
    ];
    let pdf = '%PDF-1.4\n';
    const offsets = objects.map((body, i) => {
        const at = pdf.length;
        pdf += `${i + 1} 0 obj${body}endobj\n`;
        return at;
    });
    const xref = pdf.length;
    pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
    await knowledge.addDocument('s2', { name: 'g.pdf', buffer: Buffer.from(pdf, 'latin1') });
    assert.match(knowledge.getRelevantContext('s2', 'garantia'), /doze meses/);
});
