const config = require('./config'); // primeiro: define fuso, segredos e pastas
const fs = require('fs');
const path = require('path');
const http = require('http');
const { randomUUID } = require('crypto');
const { logger } = require('./services/logger');

// O terminal que iniciou o processo pode fechar; EPIPE não deve derrubar o servidor.
for (const stream of [process.stdout, process.stderr]) stream.on('error', () => {});
process.on('unhandledRejection', (err) => logger.error('Promise rejeitada', { error: err?.message, stack: err?.stack }));
process.on('uncaughtException', (err) => logger.error('Exceção não tratada', { error: err?.message, stack: err?.stack }));

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const multer = require('multer');
const { Server } = require('socket.io');
const { APIError } = require('openai');

const db = require('./db/database');
const TenantEmitter = require('./realtime');
const SessionManager = require('./services/sessionManager');
const webhookDispatcher = require('./services/webhookDispatcher');
const crmService = require('./services/crmService');
const chatService = require('./services/chatService');
const followupService = require('./services/followupService');
const broadcastService = require('./services/broadcastService');
const notificationService = require('./services/notificationService');
const schedulingService = require('./services/schedulingService');
const automationService = require('./services/automationService');
const radarService = require('./services/radarService');
const backupService = require('./services/backupService');
const owner = require('./services/owner');
const AgentBridge = require('./services/agent');
const { createPanel } = require('./services/agent/panel');
const { createCommands } = require('./services/agent/commands');
const { resumeAfterHours } = require('./services/baileys/messageHandler');
const openRouter = require('./services/ai/openrouter');
const { authenticate, requireAuth } = require('./middleware/tenant');
const requireSession = require('./middleware/session');
const ownership = require('./middleware/ownership');

const origin = config.ALLOWED_ORIGINS.length ? config.ALLOWED_ORIGINS : false; // só o próprio painel
const PANEL_DIR = path.join(__dirname, '..', 'painel');
const IMAGE_TYPES = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };

function createApp() {
    const app = express();
    const server = http.createServer(app);
    const io = new Server(server, { cors: { origin, methods: ['GET', 'POST'] }, maxHttpBufferSize: 5e6 });
    const events = new TenantEmitter(io);
    const sessionManager = new SessionManager(events);

    const bridge = new AgentBridge(sessionManager, events);
    const panel = createPanel(bridge);
    const commands = createCommands(bridge, panel);
    const state = { ready: false, shutdown: () => {} };
    sessionManager.onLoggedOut = () => bridge.notice('o WhatsApp foi desvinculado do MultBot. Para voltar, abra o Espaço MultBot e leia o QR Code.');

    crmService.setIo(events);
    notificationService.setIo(events);
    automationService.init(sessionManager);

    app.disable('x-powered-by');
    app.set('trust proxy', 'loopback'); // só um proxy da própria máquina pode informar o IP
    app.use(
        helmet({
            crossOriginResourcePolicy: { policy: 'cross-origin' },
            contentSecurityPolicy: {
                directives: {
                    connectSrc: ["'self'", 'ws:', 'wss:', 'https:'],
                    imgSrc: ["'self'", 'data:', 'blob:', 'http:', 'https:'],
                    mediaSrc: ["'self'", 'data:', 'blob:', 'https:'],
                    upgradeInsecureRequests: null // o painel local é http
                }
            }
        })
    );
    app.use(cors({ origin }));
    app.use(compression());

    app.use((req, res, next) => {
        req.requestId = randomUUID();
        const start = Date.now();
        const route = req.path; // sem a query string, que pode conter chaves
        res.on('finish', () => {
            const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'debug';
            logger[level]('Requisição', { method: req.method, route, status: res.statusCode, ms: Date.now() - start, requestId: req.requestId });
        });
        next();
    });

    // --- PÚBLICO (com autenticação própria e corpo pequeno) ---
    const uploadsDir = path.join(config.DATA_DIR, 'public', 'uploads');
    fs.mkdirSync(path.join(uploadsDir, 'products'), { recursive: true });
    app.use('/uploads', express.static(uploadsDir, { maxAge: '7d' }));

    const smallJson = express.json({ limit: '200kb' });
    app.use('/api/auth', smallJson, require('./routes/auth'));
    app.use('/api/agente', require('./routes/agent')({ commands, panel, isReady: () => state.ready, shutdown: () => state.shutdown() }));
    app.use('/api/external', express.json({ limit: '1mb' }), require('./routes/api_external')(sessionManager));

    // --- PRIVADO: tudo abaixo exige login ---
    app.use('/api', requireAuth, express.json({ limit: '100mb' }), (req, res, next) => {
        req.body ??= {};
        next();
    });

    app.use('/api/sessions', require('./routes/sessions')(sessionManager, events));
    app.use('/api/scheduling', require('./routes/scheduling')(sessionManager));
    app.use('/api/quick-replies', require('./routes/quickReplies')(sessionManager));
    app.use('/api/:sessionId/catalog', requireSession(sessionManager), require('./routes/catalog')(sessionManager, events));

    app.post('/api/validate-key', async (req, res) => res.json({ valid: await openRouter.validateKey(req.body.apiKey) }));

    const productUpload = multer({
        storage: multer.diskStorage({
            destination: path.join(uploadsDir, 'products'),
            // Extensão pelo tipo, não pelo nome enviado: impede publicar .html ou .svg com scripts.
            filename: (req, file, cb) => cb(null, `prod-${randomUUID()}${IMAGE_TYPES[file.mimetype]}`)
        }),
        limits: { fileSize: 5 * 1024 * 1024 },
        fileFilter: (req, file, cb) =>
            IMAGE_TYPES[file.mimetype] ? cb(null, true) : cb(Object.assign(new Error('Envie uma imagem JPG, PNG, WEBP ou GIF.'), { status: 400 }))
    });
    app.post('/api/upload/image', productUpload.single('file'), (req, res) => {
        if (!req.file) return res.status(400).json({ error: 'Nenhum arquivo enviado' });
        res.json({ url: `${req.protocol}://${req.get('host')}/uploads/products/${req.file.filename}` });
    });

    const ownsAppointment = ownership(sessionManager, 'scheduling_appointments');
    app.put('/api/appointments/:id', ownsAppointment, async (req, res) =>
        res.json(await schedulingService.updateAppointment(req.params.id, req.body))
    );
    app.delete('/api/appointments/:id', ownsAppointment, async (req, res) =>
        res.json(await schedulingService.deleteAppointment(req.params.id))
    );
    app.post('/api/appointments/:id/cancel', ownsAppointment, async (req, res) =>
        res.json(await schedulingService.cancelAppointment(req.params.id))
    );

    app.get('/api/notifications/unread', async (req, res) =>
        res.json(await notificationService.getAllUnread(sessionManager.idsFor(req.user)))
    );
    app.post('/api/notifications/read-all-global', async (req, res) => {
        await notificationService.markAllAsReadGlobal(sessionManager.idsFor(req.user));
        res.json({ success: true });
    });
    app.post('/api/notifications/:id/read', ownership(sessionManager, 'notifications'), async (req, res) => {
        await notificationService.markAsRead(req.params.id);
        res.json({ success: true });
    });
    app.post('/api/tasks/:id/complete', ownership(sessionManager, 'tasks'), async (req, res) => {
        await notificationService.completeTask(req.params.id);
        res.json({ success: true });
    });

    app.use('/api', (req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));

    // Painel já compilado: nada para montar na instalação.
    app.use(express.static(PANEL_DIR));
    app.get(/^\/(?!uploads\/|socket\.io\/)/, (req, res) => res.sendFile(path.join(PANEL_DIR, 'index.html')));

    app.use((err, req, res, next) => {
        if (res.headersSent) return next(err);
        const status = err instanceof multer.MulterError ? 400 : err.status || err.statusCode || 500;
        if (status >= 500) logger.error('Erro na requisição', { requestId: req.requestId, error: err.message, stack: err.stack });
        // Erros da OpenRouter trazem status próprio; 401 deles não pode deslogar o usuário do painel.
        if (err instanceof APIError) {
            return res.status(502).json({ error: `A IA recusou o pedido: ${err.message}` });
        }
        res.status(status).json({ error: err.message || 'Erro interno.', requestId: req.requestId });
    });

    setupSocket(io, sessionManager);
    return { app, server, io, sessionManager, events, bridge, panel, commands, state };
}

function setupSocket(io, sessionManager) {
    io.use(async (socket, next) => {
        try {
            socket.data.user = await authenticate(socket.handshake.auth?.token);
            next();
        } catch (err) {
            next(new Error(err.message));
        }
    });

    io.on('connection', (socket) => {
        const { user } = socket.data;
        socket.join(TenantEmitter.room(user.companyId));
        socket.emit('sessions', sessionManager.listFor(user));

        /** Revalida a conta a cada comando: o socket pode ficar aberto por dias. */
        const secured = (handler) => async (payload = {}) => {
            try {
                const current = await authenticate(socket.handshake.auth.token);
                if (!sessionManager.canAccess(current, payload.sessionId)) throw new Error('Sessão não encontrada.');
                await handler(payload, sessionManager.getSession(payload.sessionId));
            } catch (err) {
                socket.emit('actionError', { sessionId: payload?.sessionId, message: err.message });
            }
        };

        socket.on('updateConfig', secured(({ sessionId, config: changes }) => sessionManager.updateSessionConfig(sessionId, changes || {})));
        socket.on(
            'refreshSession',
            secured(async ({ sessionId }, { connection }) => {
                await connection.wake();
                socket.emit('status', { sessionId, connected: connection.isConnected, qr: connection.qrCode });
            })
        );
        socket.on(
            'logoutSession',
            secured(async (_, { connection }) => {
                await connection.logout();
                await connection.start();
            })
        );

        socket.on('system:factoryReset', async () => {
            try {
                await authenticate(socket.handshake.auth.token);
                await factoryReset(sessionManager);
                socket.emit('system:factoryReset:success');
                setTimeout(() => process.exit(0), 1000); // o gancho do Muse o inicia de novo
            } catch (err) {
                socket.emit('system:factoryReset:error', { message: err.message });
            }
        });
    });
}

async function factoryReset(sessionManager) {
    logger.warn('Restauração de fábrica iniciada.');
    sessionManager.stopAll();
    await db.close();
    const root = config.DATA_DIR;
    const targets = [
        ...['', '-wal', '-shm'].map((suffix) => path.join(root, `database.sqlite${suffix}`)),
        path.join(root, 'auth_info_baileys'),
        path.join(root, 'backups'),
        ...['storage', 'quick_reply_media', 'public', 'temp', 'midia'].map((dir) => path.join(config.DATA_DIR, dir))
    ];
    for (const target of targets) fs.rmSync(target, { recursive: true, force: true });
}

async function start() {
    await db.ready;
    webhookDispatcher.init(db);
    await owner.ensureOwner();
    require('./services/agent/files').ensureFolders();
    const { server, io, sessionManager, events, bridge, state } = createApp();
    // A porta vem antes do WhatsApp: se já houver outro MultBot aqui, este para sem disputar a conexão com ele.
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(config.PORT, config.HOST, resolve);
    });
    await sessionManager.initialize();
    if (!sessionManager.sessions.size) await sessionManager.createSession('principal', owner.COMPANY);
    await bridge.recover();
    await broadcastService.resumeAll(sessionManager);
    const logFailure = (name) => (err) => logger.error(name, { error: err.message });
    let resuming = false;
    const jobs = setInterval(() => {
        followupService.processJobs(chatService, sessionManager);
        radarService.alertWaiting(sessionManager).catch(logFailure('Aviso de espera'));
        if (resuming) return;
        resuming = true;
        resumeAfterHours(sessionManager, events).catch(logFailure('Retomada do expediente')).finally(() => { resuming = false; });
    }, 30000);
    const maintain = () => backupService.maintenance().catch(logFailure('Backup diário'));
    maintain();
    const housekeeping = setInterval(maintain, 3600000);

    // Máquina suspensa: o relógio pula e a conexão com o WhatsApp morre sem avisar.
    let lastTick = Date.now();
    const clock = setInterval(() => {
        const gap = Date.now() - lastTick;
        lastTick = Date.now();
        if (gap > 30000) for (const { connection } of sessionManager.sessions.values()) connection.reconnect('a máquina esteve suspensa');
    }, 5000);

    logger.info(`Servidor rodando em http://${config.HOST}:${config.PORT}`);

    let closing = false;
    const shutdown = async () => {
        if (closing) return;
        closing = true;
        clearInterval(jobs);
        clearInterval(housekeeping);
        clearInterval(clock);
        sessionManager.stopAll();
        io.close();
        await db.close().catch(() => {});
        process.exit(0);
    };
    state.shutdown = shutdown;
    state.ready = true;
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
    return { server, io, sessionManager };
}

if (require.main === module) {
    start().catch((err) => {
        logger.error('Falha ao iniciar o servidor', { error: err.message, stack: err.stack });
        console.error('Falha ao iniciar o servidor:', err.message);
        setTimeout(() => process.exit(1), 500); // dá tempo de gravar o log
    });
}

module.exports = { createApp, start };
