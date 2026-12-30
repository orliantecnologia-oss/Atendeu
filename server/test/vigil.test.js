/** A máquina que dorme: o que é anotado, o que o dono fica sabendo e o que se sugere. */
const fs = require('fs');
const path = require('path');
const { dir, db, createWorld } = require('./helpers');
const test = require('node:test');
const assert = require('node:assert/strict');
const { Vigil } = require('../services/agent/vigil');

const MIN = 60000;
const START = new Date(2026, 11, 30, 10, 0).getTime();
let count = 0;
const file = () => path.join(dir, `vigilia-${count++}.json`);
/** Deixa a máquina acordada, com o plantão de `every` em `every` minutos. */
function live(vigil, from, minutes, every) {
    for (let t = from; t < from + minutes * MIN; t += 5000) {
        vigil.tick(t);
        if (every && (t - from) % (every * MIN) === 0) vigil.round(t);
    }
    return from + minutes * MIN;
}

test.after(() => db.close());

test('acordada o tempo todo: nada a fazer; sem plantão: pede para criar', () => {
    const vigil = new Vigil(file());
    let now = live(vigil, START, 30);
    assert.match(vigil.report(now), /nenhuma vez[\s\S]*nunca passou[\s\S]*crie a tarefa/);
    now = live(vigil, now, 60, 5);
    assert.match(vigil.report(now), /12 em 24 h, a cada 5 min[\s\S]*O plantão está funcionando/);
    assert.match(vigil.report(now + 30 * MIN), /plantão parou/);
});

test('dormiu entre duas passagens: o conselho depende de a tarefa ter acordado a máquina', () => {
    const short = new Vigil(file());
    let now = live(short, START, 20, 10);
    const slept = short.tick(now + 4 * MIN);
    assert.ok(slept && !slept.restarted);
    assert.equal(short.notice(slept, now + 4 * MIN), null, 'uma parada curta não incomoda o dono');
    now = live(short, now + 4 * MIN + 5000, 10, 10);
    assert.match(short.report(now), /1 vez\(es\), 4 min no total[\s\S]*Diminua o intervalo/);

    const long = new Vigil(file());
    now = live(long, START, 20, 5);
    const night = long.tick(now + 90 * MIN);
    assert.match(long.notice(night, now + 90 * MIN), /parada por 1 h 30 min, das 10:19 às 11:50/);
    assert.equal(long.notice(night, now + 91 * MIN), null, 'um aviso a cada seis horas');
    now = live(long, now + 90 * MIN + 5000, 10, 5);
    assert.match(long.report(now), /não está cumprindo a tarefa/);
});

test('a máquina que volta reiniciada conta como parada; o desligamento do dono, não', () => {
    const saved = file();
    let now = live(new Vigil(saved), START, 10, 5);
    const back = new Vigil(saved);
    assert.equal(back.rounds.length, 2);
    const slept = back.tick(now + 40 * MIN);
    assert.equal(slept.restarted, true);
    assert.match(back.report(now + 41 * MIN), /voltou reiniciada/);
    back.close(now + 41 * MIN);
    assert.equal(new Vigil(saved).tick(now + 300 * MIN), null);

    live(new Vigil(saved), START, 1);
    assert.equal(new Vigil(saved).tick(START + 1.5 * MIN), null, 'religar em seguida não é sono');
    fs.writeFileSync(saved, '{"beat": 1');
    assert.equal(new Vigil(saved).tick(START), null, 'arquivo cortado ao meio não derruba o programa');
});

test('ao acordar: reconecta, avisa o dono, e quem esperou muito recebe desculpas', async () => {
    const w = await createWorld();
    const shop = w.open('principal', { audience: 'all' });
    let reconnected = 0;
    shop.session.connection.reconnect = () => reconnected++;
    const now = Date.now();
    w.bridge.vigil.beat = now - 50 * MIN;
    await w.bridge.tick(now);
    await w.bridge.tick(now + 5000);
    assert.equal(reconnected, 1);
    const notices = await db.all("SELECT message FROM notifications WHERE type = 'system'");
    assert.equal(notices.length, 1);
    assert.match(notices[0].message, /parada por 50 min/);

    await w.receive(shop, w.newChat(), 'vocês abrem hoje?');
    assert.doesNotMatch((await w.run('proxima')).texto, /DEMORA:/);
    await w.receive(shop, w.newChat(), 'alguém aí?');
    await db.run("UPDATE messages SET timestamp = ? WHERE content = 'alguém aí?'", [now - 47 * MIN]);
    assert.match((await w.run('proxima')).texto, /DEMORA: este contato espera há 47 min/);

    await w.run('plantao', ['inicio']);
    assert.match((await w.run('status')).texto, /Plantão: última passagem/);
    assert.match((await w.run('plantao', ['fim'])).texto, /gancho do Atendeu não está rodando/);
    await w.run('gancho');
    assert.equal((await w.run('plantao', ['fim'])).codigo, 2);
});
