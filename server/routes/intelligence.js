const express = require('express');
const crmService = require('../services/crmService');
const chatService = require('../services/chatService');
const notesService = require('../services/notesService');
const learningService = require('../services/learningService');
const radarService = require('../services/radarService');
const automationService = require('../services/automationService');
const privacyService = require('../services/privacyService');
const pacingService = require('../services/pacingService');
const followupService = require('../services/followupService');
const aiUsage = require('../services/aiUsage');
const ownership = require('../middleware/ownership');

/** Radar, automações, aprendizado, memória e privacidade. Montado dentro de /api/sessions/:sessionId. */
module.exports = (sessionManager) => {
    const router = express.Router({ mergeParams: true });
    const owns = (table, param) => ownership(sessionManager, table, param);
    const configOf = (req) => sessionManager.getSession(req.sessionId).config;

    const requireContact = async (req, res, next) => {
        req.lead = await crmService.getLead(req.sessionId, req.params.chatId);
        if (!req.lead) return res.status(404).json({ error: 'Contato não encontrado.' });
        next();
    };

    // --- RADAR ---
    router.get('/radar', async (req, res) => res.json(await radarService.list(req.sessionId)));
    router.post('/radar/:chatId/dismiss', requireContact, async (req, res) => {
        await radarService.dismiss(req.sessionId, req.params.chatId);
        res.json({ success: true });
    });

    // --- PROTEÇÃO E RITMO ---
    router.get('/protection', async (req, res) => {
        const { hours, pacing, aiBudgetUsd, guardrails } = configOf(req);
        res.json({
            hours: hours || null,
            pacing: pacing || null,
            aiBudgetUsd: aiBudgetUsd || 0,
            guardrails: guardrails !== false,
            sending: await pacingService.status(req.sessionId, configOf(req)),
            monthCost: await aiUsage.monthCost(req.sessionId)
        });
    });
    router.put('/protection', async (req, res) => {
        const { hours, pacing, aiBudgetUsd, guardrails } = req.body;
        const changes = Object.fromEntries(Object.entries({ hours, pacing, aiBudgetUsd, guardrails }).filter(([, v]) => v !== undefined));
        await sessionManager.updateSessionConfig(req.sessionId, changes);
        res.json({ success: true });
    });

    // --- EVOLUÇÃO DA IA ---
    router.get('/evolution', async (req, res) => {
        const [overview, usage, gaps] = await Promise.all([
            learningService.overview(req.sessionId),
            aiUsage.summary(req.sessionId),
            learningService.list(req.sessionId)
        ]);
        res.json({ overview, usage: { ...usage, budget: Number(configOf(req).aiBudgetUsd) || 0 }, gaps });
    });
    router.post('/gaps', async (req, res) => res.status(201).json(await learningService.answer(req.sessionId, null, req.body)));
    router.put('/gaps/:gapId', owns('ai_gaps', 'gapId'), async (req, res) => {
        const gap = await learningService.answer(req.sessionId, req.params.gapId, req.body);
        let sent = false;
        let warning;
        if (req.body.sendToCustomer && gap.chat_id) {
            // A resposta já foi ensinada; se o envio falhar, isso não se perde.
            try {
                await chatService.sendMessage(req.sessionId, gap.chat_id, gap.answer, 'text', {}, sessionManager);
                await crmService.markAnswered(req.sessionId, gap.chat_id);
                sent = true;
            } catch (err) {
                warning = `Resposta ensinada, mas não enviada ao cliente: ${err.message}`;
            }
        }
        res.json({ ...gap, sent, warning });
    });
    router.delete('/gaps/:gapId', owns('ai_gaps', 'gapId'), async (req, res) => {
        await learningService.dismiss(req.sessionId, req.params.gapId);
        res.json({ success: true });
    });

    // --- AUTOMAÇÕES ---
    const ownsAutomation = owns('automations', 'automationId');
    router.get('/automations', async (req, res) => {
        const [items, runs, columns, sequences] = await Promise.all([
            automationService.list(req.sessionId),
            automationService.runs(req.sessionId),
            crmService.getColumns(req.sessionId),
            followupService.getSequences(req.sessionId)
        ]);
        res.json({
            items,
            runs,
            columns: columns.map(({ id, title }) => ({ id, title })),
            sequences: sequences.filter((s) => s.stepsCount && s.is_active).map(({ id, name }) => ({ id, name }))
        });
    });
    router.post('/automations', async (req, res) => res.status(201).json(await automationService.save(req.sessionId, null, req.body)));
    router.put('/automations/:automationId', ownsAutomation, async (req, res) =>
        res.json(await automationService.save(req.sessionId, req.params.automationId, req.body))
    );
    router.put('/automations/:automationId/toggle', ownsAutomation, async (req, res) => {
        await automationService.toggle(req.sessionId, req.params.automationId, req.body.active);
        res.json({ success: true });
    });
    router.delete('/automations/:automationId', ownsAutomation, async (req, res) => {
        await automationService.remove(req.sessionId, req.params.automationId);
        res.json({ success: true });
    });

    // --- MEMÓRIA E PRIVACIDADE DO CONTATO ---
    router.get('/contacts/:chatId/notes', requireContact, async (req, res) => res.json(await notesService.list(req.sessionId, req.params.chatId)));
    router.post('/contacts/:chatId/notes', requireContact, async (req, res) =>
        res.status(201).json(await notesService.add(req.sessionId, req.params.chatId, req.body.content))
    );
    router.delete('/contacts/:chatId/notes/:noteId', requireContact, async (req, res) => {
        await notesService.remove(req.sessionId, req.params.chatId, req.params.noteId);
        res.json({ success: true });
    });
    router.get('/contacts/:chatId/export', requireContact, async (req, res) => {
        res.json(await privacyService.exportContact(req.sessionId, req.params.chatId));
    });
    router.delete('/contacts/:chatId', requireContact, async (req, res) => {
        await privacyService.eraseContact(req.sessionId, req.params.chatId);
        res.json({ success: true });
    });

    return router;
};
