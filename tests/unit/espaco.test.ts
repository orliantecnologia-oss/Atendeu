// @vitest-environment node
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { Actions } from '../../espaco/server/src/actions';
import { privilegedHandlers } from '../../espaco/server/src/privileged';

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'espaco-'));
const recebidos: { chave: unknown; corpo: any }[] = [];
const servidor = http.createServer((req, res) => {
    let corpo = '';
    req.on('data', (c) => (corpo += c));
    req.on('end', () => {
        recebidos.push({ chave: req.headers['x-multbot-chave'], corpo: JSON.parse(corpo) });
        const recusa = JSON.parse(corpo).op === 'recusar';
        res.writeHead(recusa ? 400 : 200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(recusa ? { error: 'Escreva o número com DDD.' } : { connected: false }));
    });
});
const ctx = (isOwner?: boolean) => ({
    viewer: isOwner === undefined ? undefined : { isOwner },
    executePrivileged: async () => privilegedHandlers.acessoLocal({}) as any
});
const pedir = (op: string, dono?: boolean, args = '{}') => Actions.multbot.handler(ctx(dono), { op, args });

beforeAll(async () => {
    process.env.MULTBOT_ARQUIVO_CHAVE = path.join(pasta, 'chave');
    process.env.HOME = pasta;
    await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok));
    process.env.MULTBOT_PORTA = String((servidor.address() as any).port);
});
afterAll(() => {
    servidor.close();
});

test('Espaço: sem instalação avisa, com a chave repassa o pedido e o estado', async () => {
    expect((await pedir('estado', true)).erro).toMatch(/não conseguiu ler a chave.*ENOENT/);
    fs.writeFileSync(path.join(pasta, 'chave'), 'chave-de-teste\n');
    const r = await pedir('autorizar', true, '{"numeros":"11 98765-4321"}');
    expect(r).toEqual({ ok: true, estado: '{"connected":false}', erro: null });
    expect(recebidos).toEqual([{ chave: 'chave-de-teste', corpo: { op: 'autorizar', args: { numeros: '11 98765-4321' } } }]);
    expect((await pedir('recusar')).erro).toBe('Escreva o número com DDD.');
});

test('Espaço: visitante não chega ao MultBot, e a chave nunca volta ao navegador', async () => {
    const antes = recebidos.length;
    const r = await pedir('estado', false);
    expect(r.ok).toBe(false);
    expect(recebidos.length).toBe(antes);
    expect(JSON.stringify(await pedir('estado', true))).not.toContain('chave-de-teste');
});

test('Espaço: MultBot desligado vira uma explicação, não um erro', async () => {
    process.env.MULTBOT_PORTA = '1';
    expect((await pedir('estado', true)).erro).toMatch(/não respondeu/);
});
