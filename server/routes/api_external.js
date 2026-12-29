const express = require('express');
const crmService = require('../services/crmService');
const { assertSafeUrl } = require('../utils/netGuard');

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

/** Validação inline sem dependências externas */
function validateBody(rules, body) {
    const errors = [];
    for (const [field, rule] of Object.entries(rules)) {
        const value = body[field];
        if (rule.required && (value === undefined || value === null || value === '')) {
            errors.push(`Campo '${field}' é obrigatório.`);
            continue;
        }
        if (value !== undefined && rule.enum && !rule.enum.includes(value)) {
            errors.push(`Campo '${field}' deve ser um de: ${rule.enum.join(', ')}.`);
        }
        if (value !== undefined && rule.minLength && String(value).length < rule.minLength) {
            errors.push(`Campo '${field}' deve ter ao menos ${rule.minLength} caracteres.`);
        }
        if (value !== undefined && rule.onlyDigits && !/^\d+$/.test(String(value).replace(/\D/g, ''))) {
            errors.push(`Campo '${field}' deve conter apenas dígitos.`);
        }
    }
    return errors;
}

/** Formata número de telefone para JID do WhatsApp */
function toJid(phone) {
    const clean = String(phone).replace(/\D/g, '');
    return clean.includes('@s.whatsapp.net') ? clean : `${clean}@s.whatsapp.net`;
}

// ─────────────────────────────────────────────────────────────────────────────
// Rate Limiter por API Key (em memória — adequado para < 1000 keys)
// ─────────────────────────────────────────────────────────────────────────────
const MAX_REQUESTS_PER_MINUTE = 60;
const rateLimitStore = new Map(); // key → { count, resetAt }

function checkRateLimit(apiKey) {
    const now = Date.now();
    const windowMs = 60 * 1000;
    let entry = rateLimitStore.get(apiKey);

    if (!entry || now > entry.resetAt) {
        entry = { count: 0, resetAt: now + windowMs };
        rateLimitStore.set(apiKey, entry);
    }

    entry.count++;
    const remaining = Math.max(0, MAX_REQUESTS_PER_MINUTE - entry.count);
    const exceeded = entry.count > MAX_REQUESTS_PER_MINUTE;

    return { exceeded, remaining, resetAt: entry.resetAt };
}

// Limpar store de rate limit a cada 5 min para evitar crescimento sem controle
setInterval(
    () => {
        const now = Date.now();
        for (const [key, entry] of rateLimitStore.entries()) {
            if (now > entry.resetAt) rateLimitStore.delete(key);
        }
    },
    5 * 60 * 1000
).unref();

// ─────────────────────────────────────────────────────────────────────────────
// Definição das Rotas
// ─────────────────────────────────────────────────────────────────────────────
module.exports = function (sessionManager) {
    const router = express.Router();

    // ── 1. HEALTH CHECK (sem autenticação) ──────────────────────────────────
    router.get('/health', (req, res) => {
        res.json({
            status: 'ok',
            uptime_seconds: Math.floor(process.uptime()),
            checked_at: new Date().toISOString()
        });
    });

    // ── 2. AUTH MIDDLEWARE ───────────────────────────────────────────────────
    const authMiddleware = (req, res, next) => {
        const apiKey = req.headers['x-api-key'] || req.query.apiKey;

        if (!apiKey) {
            return res.status(401).json({ error: 'API Key obrigatória. Use o header X-API-KEY.' });
        }

        const found = sessionManager.findByApiKey(apiKey, req.headers['x-session-id'] || req.query.sessionId);
        const session = found && {
            ...found.config,
            connection: found.connection,
            status: { connected: found.connection.isConnected }
        };

        if (!session) {
            return res.status(403).json({ error: 'API Key inválida ou sessão não encontrada.' });
        }

        // Rate Limit
        const { exceeded, remaining, resetAt } = checkRateLimit(apiKey);
        res.setHeader('X-RateLimit-Limit', MAX_REQUESTS_PER_MINUTE);
        res.setHeader('X-RateLimit-Remaining', remaining);
        res.setHeader('X-RateLimit-Reset', new Date(resetAt).toISOString());

        if (exceeded) {
            return res.status(429).json({
                error: 'Rate limit excedido. Máximo de 60 requisições por minuto.',
                retry_after: Math.ceil((resetAt - Date.now()) / 1000)
            });
        }

        req.botSession = session;
        next();
    };

    router.use(authMiddleware);

    // ── 3. SEND MESSAGE ──────────────────────────────────────────────────────
    router.post('/send-message', async (req, res) => {
        req.body ??= {};
        const { phone, message, type = 'text', mediaUrl, fileName } = req.body;
        const VALID_TYPES = ['text', 'image', 'audio', 'video', 'document'];

        // Validação de payload
        const errors = validateBody(
            {
                phone: { required: true, minLength: 10 },
                type: { enum: VALID_TYPES }
            },
            req.body
        );

        if (type === 'text' && !message) {
            errors.push("Campo 'message' é obrigatório para type='text'.");
        }
        if (['image', 'audio', 'video', 'document'].includes(type) && !mediaUrl) {
            errors.push(`Campo 'mediaUrl' é obrigatório para type='${type}'.`);
        }
        if (errors.length) {
            return res.status(400).json({ error: 'Payload inválido.', details: errors });
        }

        const session = req.botSession;
        if (!session.connection?.isConnected) {
            return res.status(503).json({ error: 'Bot desconectado. Verifique o status em /api/external/status.' });
        }

        if (type !== 'text') {
            try {
                await assertSafeUrl(mediaUrl);
            } catch (err) {
                return res.status(400).json({ error: `mediaUrl: ${err.message}` });
            }
        }

        try {
            const jid = toJid(phone);
            const sock = session.connection.sock;

            switch (type) {
                case 'text':
                    await sock.sendMessage(jid, { text: message });
                    break;
                case 'image':
                    await sock.sendMessage(jid, { image: { url: mediaUrl }, caption: message || '' });
                    break;
                case 'audio':
                    await sock.sendMessage(jid, {
                        audio: { url: mediaUrl },
                        ptt: true,
                        mimetype: 'audio/ogg; codecs=opus'
                    });
                    break;
                case 'video':
                    await sock.sendMessage(jid, { video: { url: mediaUrl }, caption: message || '' });
                    break;
                case 'document':
                    await sock.sendMessage(jid, {
                        document: { url: mediaUrl },
                        caption: message || '',
                        fileName: fileName || 'documento'
                    });
                    break;
            }

            res.json({ success: true, status: 'sent', to: jid, type });
        } catch (error) {
            console.error('[API /send-message] Erro:', error.message);
            res.status(500).json({ error: 'Falha ao enviar mensagem.', details: error.message });
        }
    });

    // ── 4. SEND PRESENCE ─────────────────────────────────────────────────────
    router.post('/send-presence', async (req, res) => {
        req.body ??= {};
        const { phone, presence = 'composing' } = req.body;
        const VALID_PRESENCE = ['composing', 'recording', 'paused', 'available', 'unavailable'];

        const errors = validateBody(
            {
                phone: { required: true, minLength: 10 },
                presence: { enum: VALID_PRESENCE }
            },
            req.body
        );

        if (errors.length) return res.status(400).json({ error: 'Payload inválido.', details: errors });

        const session = req.botSession;
        if (!session.connection?.isConnected) return res.status(503).json({ error: 'Bot desconectado.' });

        try {
            await session.connection.sock.sendPresenceUpdate(presence, toJid(phone));
            res.json({ success: true, status: presence, to: toJid(phone) });
        } catch (error) {
            res.status(500).json({ error: 'Falha ao atualizar presença.', details: error.message });
        }
    });

    // ── 5. CONTACTS ──────────────────────────────────────────────────────────
    router.get('/contacts', async (req, res) => {
        const session = req.botSession;
        const leads = await crmService.getLeads(session.id);
        const contacts = leads.map((l) => ({
            id: l.chatId,
            name: l.name,
            email: l.email,
            tags: l.tags,
            status: l.status
        }));
        res.json({ success: true, count: contacts.length, contacts });
    });

    // ── 6. GROUPS ────────────────────────────────────────────────────────────
    router.get('/groups', async (req, res) => {
        const session = req.botSession;
        if (!session.connection?.isConnected) return res.status(503).json({ error: 'Bot desconectado.' });
        try {
            const groups = await session.connection.sock.groupFetchAllParticipating();
            res.json({ success: true, count: Object.keys(groups).length, groups });
        } catch (error) {
            res.status(500).json({ error: 'Falha ao buscar grupos.', details: error.message });
        }
    });

    // ── 7. ME ────────────────────────────────────────────────────────────────
    router.get('/me', (req, res) => {
        const session = req.botSession;
        const me = session.connection?.sock?.user || null;
        res.json({
            success: true,
            connected: !!me,
            me: me ? { id: me.id, name: me.name } : null,
            sessionId: session.id
        });
    });

    // ── 8. STATUS ────────────────────────────────────────────────────────────
    router.get('/status', (req, res) => {
        const session = req.botSession;
        res.json({
            id: session.id,
            name: session.name,
            connected: !!session.connection?.isConnected,
            webhookEnabled: session.webhookEnabled,
            platform: 'MultBot Engine v3.0'
        });
    });

    // ── 9. SESSION RESTART ───────────────────────────────────────────────────
    router.post('/session/restart', async (req, res) => {
        const session = req.botSession;
        try {
            if (!session.connection) return res.status(404).json({ error: 'Conexão não encontrada.' });
            // Inicia restart sem await para não travar resposta
            session.connection
                .logout()
                .then(() => session.connection.start())
                .catch(console.error);
            res.json({ success: true, message: 'Restart da sessão iniciado. Aguarde novo QR Code se necessário.' });
        } catch (error) {
            res.status(500).json({ error: 'Falha ao reiniciar sessão.', details: error.message });
        }
    });

    return router;
};
