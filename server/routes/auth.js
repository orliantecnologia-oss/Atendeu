const express = require('express');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const db = require('../db/database');
const owner = require('../services/owner');
const { requireAuth, signToken } = require('../middleware/tenant');

const router = express.Router();
const limiter = rateLimit({
    windowMs: 15 * 60000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Muitas tentativas. Aguarde 15 minutos.' }
});

const load = () => db.get('SELECT * FROM users WHERE id = ?', [owner.OWNER]);

router.post('/login', limiter, async (req, res) => {
    const user = await load();
    if (!(await bcrypt.compare(String(req.body?.password || ''), user.password_hash))) {
        return res.status(401).json({ error: 'Senha incorreta.' });
    }
    res.json({ token: signToken(user) });
});

router.post('/link', limiter, async (req, res) => {
    if (!owner.useLink(String(req.body?.code || ''))) {
        return res.status(401).json({ error: 'Este link já foi usado ou venceu. Peça outro com: multbot painel' });
    }
    res.json({ token: signToken(await load()) });
});

router.get('/me', requireAuth, (req, res) => res.json({ user: req.user }));

router.post('/password', limiter, requireAuth, async (req, res) => {
    const { current, next } = req.body || {};
    if (!(await bcrypt.compare(String(current || ''), (await load()).password_hash))) {
        return res.status(400).json({ error: 'A senha atual não confere.' });
    }
    if (typeof next !== 'string' || next.length < 8) return res.status(400).json({ error: 'A senha nova precisa ter ao menos 8 caracteres.' });
    await owner.setPassword(next);
    res.json({ token: signToken(await load()) });
});

module.exports = router;
