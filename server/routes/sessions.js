const express = require('express');
const fs = require('fs');
const os = require('os');
const multer = require('multer');
const { randomUUID } = require('crypto');
const db = require('../db/database');
const requireSession = require('../middleware/session');
const ownership = require('../middleware/ownership');
const crmService = require('../services/crmService');
const chatService = require('../services/chatService');
const statsService = require('../services/statsService');
const knowledgeBase = require('../services/knowledgeBase');
const followupService = require('../services/followupService');
const broadcastService = require('../services/broadcastService');
const notificationService = require('../services/notificationService');
const quickReplyMediaService = require('../services/quickReplyMediaService');
const copilotService = require('../services/copilotService');
const learningService = require('../services/learningService');

/** Rotas de /api/sessions. O login já foi validado antes de chegar aqui. */
module.exports = (sessionManager, io) => {
    const root = express.Router();
    const router = express.Router({ mergeParams: true });
    const owns = (table, param) => ownership(sessionManager, table, param);
    const memoryUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });
    const diskUpload = multer({ dest: os.tmpdir(), limits: { fileSize: 100 * 1024 * 1024 } });

    root.get('/', (req, res) => res.json(sessionManager.listFor(req.user)));

    root.post('/', async (req, res) => {
        const session = await sessionManager.createSession(String(req.body?.id || ''), req.user.companyId);
        res.status(201).json(session.config);
    });

    root.use('/:sessionId', requireSession(sessionManager), router);

    router.delete('/', async (req, res) => {
        await sessionManager.deleteSession(req.sessionId);
        res.json({ success: true });
    });

    router.post('/config', async (req, res) => {
        await sessionManager.updateSessionConfig(req.sessionId, req.body);
        res.json({ success: true });
    });

    router.post('/test-chat', async (req, res) => {
        const { message, history } = req.body;
        if (!message) return res.status(400).json({ error: 'Escreva uma mensagem para testar.' });
        res.json(await sessionManager.testSession(req.sessionId, String(message), Array.isArray(history) ? history : []));
    });

    router.get('/stats', async (req, res) => res.json(await statsService.getDashboardStats(req.sessionId, req.query.range)));

    // --- BASE DE CONHECIMENTO ---
    router.get('/knowledge', (req, res) => res.json(knowledgeBase.getDocuments(req.sessionId)));

    router.post('/knowledge', memoryUpload.single('file'), async (req, res) => {
        if (!req.file) return res.status(400).json({ error: 'Arquivo obrigatório' });
        res.json(await knowledgeBase.addDocument(req.sessionId, req.file));
    });

    router.delete('/knowledge/:filename', async (req, res) => {
        if (req.params.filename === knowledgeBase.TAUGHT) await learningService.clearTaught(req.sessionId);
        knowledgeBase.deleteDocument(req.sessionId, req.params.filename);
        res.json({ success: true });
    });

    router.use(require('./intelligence')(sessionManager));

    // --- CRM ---
    router.get('/leads', async (req, res) => {
        const { tag } = req.query;
        res.json(tag ? await crmService.getLeadsByTag(req.sessionId, tag) : await crmService.getLeads(req.sessionId));
    });
    router.get('/leads/tag/:tag', async (req, res) => res.json(await crmService.getLeadsByTag(req.sessionId, req.params.tag)));
    router.get('/tags', async (req, res) => res.json(await crmService.getAllTags(req.sessionId)));

    router.post('/leads/manual', async (req, res) => {
        const { name, phone, email, tags, addToKanban } = req.body;
        if (!name || String(phone || '').replace(/\D/g, '').length < 10) {
            return res.status(400).json({ error: 'Informe o nome e um telefone com DDD.' });
        }
        try {
            res.json(await crmService.addManualLead(req.sessionId, name, String(phone), email, tags, addToKanban));
        } catch (err) {
            res.status(400).json({ error: err.message });
        }
    });

    router.post('/leads/:chatId/status', async (req, res) => {
        const lead = await crmService.updateLeadStatus(req.sessionId, req.params.chatId, req.body.status);
        if (!lead) return res.status(404).json({ error: 'Contato não encontrado.' });
        res.json(lead);
    });

    // --- COLUNAS DO KANBAN ---
    const broadcastColumns = async (sessionId) => {
        const columns = await crmService.getColumns(sessionId);
        io.emit('columnsUpdated', { sessionId, columns });
        return columns;
    };
    router.get('/columns', async (req, res) => res.json(await crmService.getColumns(req.sessionId)));
    router.post('/columns', async (req, res) => {
        const column = await crmService.addColumn(req.sessionId, req.body.title, req.body.color);
        await broadcastColumns(req.sessionId);
        res.json(column);
    });
    router.put('/columns/:colId', async (req, res) => {
        await crmService.updateColumn(req.sessionId, req.params.colId, req.body);
        const columns = await broadcastColumns(req.sessionId);
        res.json(columns.find((c) => c.id === req.params.colId));
    });
    router.delete('/columns/:colId', async (req, res) => {
        await crmService.deleteColumn(req.sessionId, req.params.colId);
        await broadcastColumns(req.sessionId);
        res.json({ success: true });
    });

    // --- FOLLOW-UP ---
    const ownsSequence = owns('followup_sequences', 'seqId');
    router.get('/followup/sequences', async (req, res) => res.json(await followupService.getSequences(req.sessionId)));
    router.post('/followup/sequences', async (req, res) =>
        res.json(await followupService.createSequence(req.sessionId, req.body.name, req.body.trigger_type))
    );
    router.put('/followup/sequences/:seqId', ownsSequence, async (req, res) =>
        res.json((await followupService.updateSequence(req.sessionId, req.params.seqId, req.body)) || { id: req.params.seqId })
    );
    router.delete('/followup/sequences/:seqId', ownsSequence, async (req, res) => {
        await followupService.deleteSequence(req.sessionId, req.params.seqId);
        res.json({ success: true });
    });
    router.put('/followup/sequences/:seqId/toggle', ownsSequence, async (req, res) => {
        await followupService.toggleSequence(req.sessionId, req.params.seqId, req.body.isActive);
        res.json({ success: true });
    });
    router.get('/followup/sequences/:seqId/steps', ownsSequence, async (req, res) =>
        res.json(await followupService.getSteps(req.params.seqId))
    );
    router.post('/followup/sequences/:seqId/steps', ownsSequence, async (req, res) => {
        if (!Array.isArray(req.body.steps)) return res.status(400).json({ error: 'Lista de passos inválida.' });
        res.json(await followupService.updateSteps(req.params.seqId, req.body.steps));
    });
    router.post('/followup/sequences/:seqId/enroll', ownsSequence, async (req, res) => {
        const lead = await crmService.getLead(req.sessionId, req.body.chatId);
        if (!lead) return res.status(404).json({ error: 'Contato não encontrado.' });
        try {
            await followupService.enrollLead(req.sessionId, lead.id, lead.chatId, req.params.seqId);
            res.json({ success: true });
        } catch (err) {
            res.status(400).json({ error: err.message });
        }
    });

    // --- CHAT AO VIVO ---
    const listChats = async (req, res) => res.json(await chatService.getBotActiveChats(req.sessionId));
    router.get('/chats', listChats);
    router.get('/chats/bot-active', listChats);
    router.get('/chats/:chatId/messages', async (req, res) =>
        res.json(await chatService.getChatMessages(req.sessionId, req.params.chatId))
    );
    router.post('/chats/:chatId/toggle-bot', async (req, res) =>
        res.json(await chatService.toggleBotPause(req.sessionId, req.params.chatId, req.body.paused))
    );
    router.post('/chats/:chatId/copilot', async (req, res) =>
        res.json(await copilotService.assist(sessionManager.getSession(req.sessionId).config, req.params.chatId))
    );

    router.post('/chats/:chatId/send', diskUpload.single('file'), async (req, res) => {
        const { type = 'text', text, caption, ptt } = req.body;
        const file = req.file;
        try {
            if (type === 'text' ? !text : !file) {
                return res.status(400).json({ error: 'Conteúdo da mensagem faltando (texto ou arquivo).' });
            }
            const options = {
                caption,
                ptt: ptt === 'true',
                mimetype: file?.mimetype,
                fileName: file && Buffer.from(file.originalname, 'latin1').toString('utf8')
            };
            const content = type === 'text' ? text : { url: file.path };
            const sent = await chatService.sendMessage(req.sessionId, req.params.chatId, content, type, options, sessionManager);
            await crmService.markAnswered(req.sessionId, req.params.chatId);
            res.json({ success: true, id: sent?.key?.id });
        } finally {
            if (file) fs.rm(file.path, { force: true }, () => {});
        }
    });

    router.get('/quick-replies/:mediaId/file', async (req, res) => {
        const media = await db.get(
            'SELECT m.* FROM quick_reply_media m JOIN quick_replies r ON r.id = m.reply_id WHERE m.id = ? AND r.company_id = ?',
            [req.params.mediaId, req.user.companyId]
        );
        if (!media) return res.status(404).json({ error: 'Mídia não encontrada.' });
        res.type(media.mime_type || 'application/octet-stream');
        res.sendFile(quickReplyMediaService.getFilePath(media.file_path));
    });

    // --- DISPARO EM MASSA ---
    const ownsCampaign = owns('broadcast_campaigns', 'campaignId');
    router.get('/broadcasts', async (req, res) => res.json(await broadcastService.list(req.sessionId)));
    router.post('/broadcast', async (req, res) => {
        const { campaignId, audience, messageConfig, options } = req.body;
        res.json(await broadcastService.start(req.sessionId, campaignId, audience, messageConfig, options || {}, sessionManager));
    });
    router.get('/broadcast/:campaignId', ownsCampaign, async (req, res) => {
        res.set('Cache-Control', 'no-store');
        res.json(await broadcastService.getStatus(req.params.campaignId));
    });
    router.post('/broadcast/:campaignId/control', ownsCampaign, async (req, res) =>
        res.json(await broadcastService.control(req.params.campaignId, req.body.action, sessionManager))
    );
    router.delete('/broadcast/:campaignId', ownsCampaign, async (req, res) =>
        res.json(await broadcastService.removeCampaign(req.params.campaignId))
    );
    router.post('/filter-numbers', async (req, res) => {
        const { numbers } = req.body;
        if (!Array.isArray(numbers) || !numbers.length) return res.status(400).json({ error: 'Lista de números inválida.' });
        res.json(
            await broadcastService.filterNumbers(req.sessionId, numbers, sessionManager, (progress) =>
                io.emit('filterProgress', { sessionId: req.sessionId, ...progress })
            )
        );
    });

    router.get('/broadcast-scripts', async (req, res) => {
        const rows = await db.all('SELECT * FROM broadcast_scripts WHERE session_id = ? ORDER BY created_at DESC', [req.sessionId]);
        res.json(rows.map((s) => ({ ...s, sequence_data: JSON.parse(s.sequence_data) })));
    });
    router.post('/broadcast-scripts', async (req, res) => {
        const { name, sequence_data } = req.body;
        if (!name || !sequence_data) return res.status(400).json({ error: 'Informe o nome e a sequência do modelo.' });
        const id = `script_${randomUUID()}`;
        await db.run('INSERT INTO broadcast_scripts (id, session_id, name, sequence_data, created_at) VALUES (?, ?, ?, ?, ?)', [
            id, req.sessionId, name, JSON.stringify(sequence_data), Date.now()
        ]);
        res.json({ id, name, success: true });
    });
    router.delete('/broadcast-scripts/:scriptId', owns('broadcast_scripts', 'scriptId'), async (req, res) => {
        await db.run('DELETE FROM broadcast_scripts WHERE id = ?', [req.params.scriptId]);
        res.json({ success: true });
    });

    // --- NOTIFICAÇÕES E TAREFAS ---
    router.get('/notifications', async (req, res) => res.json(await notificationService.getUnread(req.sessionId)));
    router.post('/notifications/read-all', async (req, res) => {
        await notificationService.markAllAsRead(req.sessionId);
        res.json({ success: true });
    });
    router.get('/tasks', async (req, res) => res.json(await notificationService.getTasks(req.sessionId)));

    return root;
};
