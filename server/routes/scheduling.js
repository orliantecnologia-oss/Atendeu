const express = require('express');
const schedulingService = require('../services/schedulingService');

const requireSession = require('../middleware/session');
const ownership = require('../middleware/ownership');

module.exports = (sessionManager) => {
    const router = express.Router();
    router.use(requireSession(sessionManager, (req) => req.get('x-session-id')));
    const getSessionId = (req) => req.sessionId;

    // --- Availability Routes ---
    router.get('/availability', async (req, res) => {
        try {
            const rules = await schedulingService.getAvailability(getSessionId(req));
            res.json(rules);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.post('/availability', async (req, res) => {
        try {
            const rules = Array.isArray(req.body) ? req.body : req.body.rules;
            if (!Array.isArray(rules)) throw new Error('Formato de regras inválido. Esperado array ou { rules: [] }');

            await schedulingService.setAvailability(getSessionId(req), rules);
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // --- Appointment Routes ---
    router.get('/appointments', async (req, res) => {
        try {
            const { start, end } = req.query;
            // Default to a wide range if not specified to ensure data is returned
            const startTime = start ? Number(start) : 0;
            const endTime = end ? Number(end) : 32503680000000; // Year 3000

            const appointments = await schedulingService.getAppointments(getSessionId(req), startTime, endTime);
            res.json(appointments);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.post('/appointments', async (req, res) => {
        try {
            const appointment = await schedulingService.createAppointment({
                ...req.body,
                sessionId: getSessionId(req)
            });
            res.json(appointment);
        } catch (err) {
            res.status(err.status || 400).json({ error: err.message });
        }
    });

    router.delete('/appointments/:id', ownership(sessionManager, 'scheduling_appointments'), async (req, res) => {
        try {
            await schedulingService.cancelAppointment(req.params.id);
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    return router;
};
