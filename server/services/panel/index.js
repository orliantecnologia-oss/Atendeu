/**
 * O painel: recebe uma operação, executa e devolve o que a tela aberta precisa mostrar.
 * O Espaço consulta a cada poucos segundos; quando nada mudou, a resposta é só "igual".
 */
const crypto = require('crypto');
const db = require('../../db/database');
const { base, screens } = require('./views');
const { createOperations } = require('./operations');
const pulse = require('../../utils/pulse');

const TICK = 30000; // o que muda sozinho com o relógio (pausas, esperas) aparece em até meio minuto
const LIGHT = new Set(['arquivo', 'midia', 'buscar', 'amostra', 'contatosExportar', 'prospectosExportar', 'contatoDados', 'relatorioCsv', 'configuracaoExportar', 'linkQr']); // só o resultado importa
const instance = crypto.randomUUID().slice(0, 8);
const fail = (status, message) => Object.assign(new Error(message), { status });

function createPanel(bridge) {
    const operations = createOperations(bridge);
    const signature = (view) => {
        const { config } = bridge.main();
        const paused = config.pausedUntil > Date.now() ? 1 : 0;
        const shape = crypto.createHash('sha256').update(JSON.stringify(view)).digest('hex').slice(0, 12);
        return `${instance}.${db.changes()}.${pulse.value()}.${paused}.${Math.floor(Date.now() / TICK)}.${shape}`;
    };

    /** O estado para a tela pedida em ver. tenho: o sinal da última resposta que o painel guardou. */
    async function state(view) {
        const { tenho, ...wanted } = view || {};
        if (tenho && tenho === signature(wanted)) return { igual: true, sinal: tenho };
        const now = Date.now();
        const { config } = bridge.main();
        const screen = Object.hasOwn(screens, String(wanted.tela)) ? await screens[wanted.tela](bridge, config.id, wanted, now) : null;
        const common = await base(bridge, now);
        return { ...common, tela: wanted.tela || null, dados: screen, sinal: signature(wanted) };
    }

    async function run(operation = 'estado', args = {}) {
        if (!Object.hasOwn(operations, String(operation))) throw fail(400, 'Operação desconhecida. O painel e o programa podem estar em versões diferentes.');
        const { ver, ...rest } = args || {};
        const result = await operations[operation](rest);
        if (LIGHT.has(operation)) return { resultado: result };
        return { ...(await state(operation === 'estado' ? ver : { ...ver, tenho: null })), ...(result && typeof result === 'object' ? { resultado: result } : {}) };
    }

    return { run, operations };
}

module.exports = { createPanel };
