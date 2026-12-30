/** Servidor do MultBot: atende a linha de comando do Muse e o painel. Só escuta nesta máquina. */
const config = require('./config'); // primeiro: define fuso, segredos e pastas
const crypto = require('crypto');
const http = require('http');

// O terminal que iniciou o processo pode fechar; EPIPE não deve derrubar o servidor.
for (const stream of [process.stdout, process.stderr]) stream.on('error', () => {});
for (const level of ['log', 'warn', 'error']) {
    const write = console[level].bind(console);
    console[level] = (...args) => write(new Date().toLocaleString('sv-SE'), ...args);
}
process.on('unhandledRejection', (err) => console.error('[Erro] Promise rejeitada:', err?.stack || err));
process.on('uncaughtException', (err) => console.error('[Erro] Não tratado:', err?.stack || err));

const db = require('./db/database');
const SessionManager = require('./services/sessionManager');
const AgentBridge = require('./services/agent');
const { createPanel } = require('./services/panel');
const { createCommands } = require('./services/agent/commands');
const { resumeAfterHours } = require('./services/baileys/messageHandler');
const files = require('./services/agent/files');
const automationService = require('./services/automationService');
const backupService = require('./services/backupService');
const campaignService = require('./services/campaignService');
const chatService = require('./services/chatService');
const crmService = require('./services/crmService');
const followupService = require('./services/followupService');
const ownerService = require('./services/ownerService');
const radarService = require('./services/radarService');
const ratingService = require('./services/ratingService');
const scheduledService = require('./services/scheduledService');
const schedulingService = require('./services/schedulingService');
const webhookDispatcher = require('./services/webhookDispatcher');
const owner = require('./services/owner');
const { isOn } = require('./utils/schedule');

const MAX_BODY = 200 * 1024;
const JOBS_MS = 30000;
const CAMPAIGN_MS = Number(process.env.MULTBOT_DISPARO_MS) || 2000;

const hash = (text) => crypto.createHash('sha256').update(String(text || '')).digest();
const LOCAL = hash(config.LOCAL_KEY);
const SPACE = hash(config.SPACE_KEY);
/** Comparação em tempo constante: o tempo da resposta não ajuda a adivinhar a chave. */
const matches = (req, key) => crypto.timingSafeEqual(hash(req.headers['x-multbot-chave']), key);

function reply(res, status, body) {
    if (res.headersSent) return;
    const data = JSON.stringify(body);
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(data), 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(data);
}

function readBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on('data', (chunk) => {
            size += chunk.length;
            if (size <= MAX_BODY) chunks.push(chunk); // o resto é lido e descartado, para a resposta chegar
        });
        req.on('error', reject);
        req.on('end', () => {
            if (size > MAX_BODY) return reject(Object.assign(new Error('Pedido grande demais.'), { status: 413 }));
            try {
                resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') || {});
            } catch {
                reject(Object.assign(new Error('O pedido não é um JSON válido.'), { status: 400 }));
            }
        });
    });
}

function createApp() {
    const sessionManager = new SessionManager();
    const bridge = new AgentBridge(sessionManager);
    const panel = createPanel(bridge);
    const commands = createCommands(bridge, panel.operations);
    const state = { ready: false, shutdown: () => {} };
    sessionManager.onLoggedOut = () => bridge.notice('o WhatsApp foi desvinculado do MultBot. Para voltar, abra o Espaço MultBot e leia o QR Code.');
    sessionManager.onOwnerMessage = (sessionId, text) => ownerService.handle(sessionManager, sessionId, text);
    automationService.init(sessionManager);

    const routes = {
        /** Linha de comando: só quem lê os arquivos do dono nesta máquina tem a chave local. */
        async '/api/agente'(req, res) {
            if (!matches(req, LOCAL)) return reply(res, 401, { error: 'Chave local inválida.' });
            const { comando, args, entrada, arquivos } = await readBody(req);
            if (!state.ready) return reply(res, 503, { error: 'Iniciando.' });
            if (comando === 'parar') {
                reply(res, 200, { codigo: 0, texto: 'MultBot parado.' });
                return void setTimeout(() => state.shutdown(), 100);
            }
            reply(res, 200, await commands(comando, Array.isArray(args) ? args : [], entrada, Array.isArray(arquivos) ? arquivos : []));
        },
        /** Painel: a chave do Espaço só abre as operações da tela. */
        async '/api/agente/painel'(req, res) {
            if (!matches(req, LOCAL) && !matches(req, SPACE)) return reply(res, 401, { error: 'Chave do painel inválida.' });
            const { op, args } = await readBody(req);
            if (!state.ready) return reply(res, 503, { error: 'O MultBot está iniciando.' });
            reply(res, 200, await panel.run(String(op || 'estado'), args));
        }
    };

    const server = http.createServer(async (req, res) => {
        const path = req.url.split('?')[0];
        if (req.method !== 'POST' || !Object.hasOwn(routes, path)) return reply(res, 404, { error: 'Este endereço não existe. O painel fica no Espaço MultBot, dentro do Muse.' });
        try {
            await routes[path](req, res);
        } catch (err) {
            const status = err.status >= 400 && err.status < 600 ? err.status : 500;
            if (status === 500) console.error('[Painel]', err.stack || err.message);
            reply(res, status, { error: status === 500 ? 'Algo falhou no MultBot. Tente de novo; se continuar, peça ao Muse para ver "multbot log".' : err.message });
        }
    });
    return { server, sessionManager, bridge, panel, commands, state };
}

/** Repete uma tarefa sem deixar duas rodadas se sobreporem. */
function every(ms, name, run) {
    let busy = false;
    return setInterval(async () => {
        if (busy) return;
        busy = true;
        try {
            await run();
        } catch (err) {
            console.error(`[${name}]`, err.message);
        } finally {
            busy = false;
        }
    }, ms);
}

function startJobs({ sessionManager: manager, bridge }) {
    let wasOn = null;
    const jobs = [
        ['Sequências', () => followupService.processJobs(chatService, manager)],
        ['Aviso de espera', () => radarService.alertWaiting(manager)],
        ['Retomada do expediente', () => resumeAfterHours(manager)],
        ['Mensagens agendadas', () => scheduledService.sendDue(chatService, manager)],
        ['Lembretes', () => schedulingService.remindDue(chatService, manager)],
        ['Avaliações', () => ratingService.askDue(chatService, manager)],
        ['Resumo do dia', () => ownerService.sendDue(manager)],
        // A pausa com hora marcada acabou: quem escreveu nesse tempo entra na fila.
        ['Volta da pausa', async () => {
            const on = isOn(bridge.main().config);
            if (wasOn === false && on) await bridge.recover();
            wasOn = on;
        }]
    ];
    let lastTick = Date.now();
    return [
        every(JOBS_MS, 'Tarefas', async () => {
            for (const [name, run] of jobs) await Promise.resolve(run()).catch((err) => console.error(`[${name}]`, err.message));
        }),
        every(5000, 'Webhook', () => webhookDispatcher.process()),
        every(CAMPAIGN_MS, 'Disparo', () => campaignService.tick(manager)),
        every(3600000, 'Manutenção', () => backupService.maintenance()),
        // Máquina suspensa: o relógio pula e a conexão com o WhatsApp morre sem avisar.
        setInterval(() => {
            const gap = Date.now() - lastTick;
            lastTick = Date.now();
            if (gap > 30000) bridge.sleeps = [...bridge.sleeps, gap].slice(-50);
            if (gap > 30000) for (const { connection } of manager.sessions.values()) connection.reconnect('a máquina esteve suspensa');
        }, 5000)
    ];
}

async function start() {
    await db.ready;
    await owner.ensureOwner();
    files.ensureFolders();
    const app = createApp();
    const { server, sessionManager, bridge, state } = app;
    // A porta vem antes do WhatsApp: se já houver outro MultBot aqui, este para sem disputar a conexão com ele.
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(config.PORT, config.HOST, resolve);
    });
    await sessionManager.initialize();
    if (!sessionManager.sessions.size) await sessionManager.createSession(owner.MAIN);
    for (const id of sessionManager.sessions.keys()) await crmService.repairStages(id);
    await campaignService.recover();
    await bridge.recover();
    backupService.maintenance().catch((err) => console.error('[Manutenção]', err.message));
    const timers = startJobs(app);
    console.log(`MultBot ${config.VERSION} em http://${config.HOST}:${config.PORT}`);

    let closing = false;
    state.shutdown = async () => {
        if (closing) return;
        closing = true;
        timers.forEach(clearInterval);
        state.ready = false;
        sessionManager.stopAll();
        // A porta só fecha depois do banco: para quem espera do lado de fora, porta fechada quer dizer banco livre.
        await db.close().catch(() => {});
        server.close();
        server.closeAllConnections();
        process.exit(0);
    };
    state.ready = true;
    process.on('SIGINT', state.shutdown);
    process.on('SIGTERM', state.shutdown);
    return app;
}

if (require.main === module) {
    start().catch((err) => {
        console.error('Falha ao iniciar:', err.message);
        process.exit(1);
    });
}

module.exports = { createApp, start };
