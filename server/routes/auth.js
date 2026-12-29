const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { randomUUID } = require('crypto');
const { rateLimit } = require('express-rate-limit');
const db = require('../db/database');
const { requireAuth } = require('../middleware/tenant');
const { JWT_SECRET, MASTER_ADMIN_EMAIL } = require('../config');

const router = express.Router();
const TRIAL_MS = 24 * 60 * 60 * 1000;
// Comparado quando o e-mail não existe, para o tempo de resposta não revelar quem tem conta.
const DUMMY_HASH = bcrypt.hashSync(randomUUID(), 10);

const limiter = (limit, message) =>
    rateLimit({
        windowMs: 15 * 60 * 1000,
        limit,
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: message }
    });

const signToken = (user) => jwt.sign({ userId: user.id, companyId: user.company_id }, JWT_SECRET, { expiresIn: '7d' });

const publicUser = (user) => ({
    id: user.id,
    name: user.name,
    email: user.email,
    company_id: user.company_id,
    isAdmin: user.email.toLowerCase() === MASTER_ADMIN_EMAIL
});

router.post('/register', limiter(10, 'Muitas tentativas de cadastro. Aguarde 15 minutos.'), async (req, res) => {
    const { name, email, password } = req.body || {};
    if (typeof name !== 'string' || typeof email !== 'string' || typeof password !== 'string' || !name.trim()) {
        return res.status(400).json({ error: 'Preencha todos os campos obrigatórios.' });
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return res.status(400).json({ error: 'E-mail inválido.' });
    if (password.length < 8) return res.status(400).json({ error: 'A senha precisa ter ao menos 8 caracteres.' });
    // Sem isto, quem se cadastrasse primeiro com o e-mail do dono viraria administrador.
    if (cleanEmail === MASTER_ADMIN_EMAIL) {
        return res
            .status(403)
            .json({ error: 'Este e-mail é reservado. Crie o administrador com "npm run create-admin".' });
    }

    if (await db.get('SELECT id FROM users WHERE lower(email) = ?', [cleanEmail])) {
        return res.status(409).json({ error: 'Este e-mail já está em uso.' });
    }
    if (await db.get('SELECT id FROM companies WHERE ip_address = ?', [req.ip])) {
        return res.status(429).json({ error: 'Apenas uma conta de Teste é permitida por dispositivo (IP Limitado).' });
    }

    const now = Date.now();
    const user = { id: randomUUID(), company_id: randomUUID(), name: name.trim().slice(0, 120), email: cleanEmail };
    const hash = await bcrypt.hash(password, 12);
    await db.run(
        "INSERT INTO companies (id, plan_id, status, trial_ends_at, ip_address, created_at) VALUES (?, 'trial', 'active', ?, ?, ?)",
        [user.company_id, now + TRIAL_MS, req.ip, now]
    );
    await db.run(
        "INSERT INTO users (id, company_id, name, email, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, 'admin', ?)",
        [user.id, user.company_id, user.name, user.email, hash, now]
    );
    res.status(201).json({ token: signToken(user), user: publicUser(user), trial_ends_at: now + TRIAL_MS });
});

router.post('/login', limiter(20, 'Muitas tentativas de login. Aguarde 15 minutos.'), async (req, res) => {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string')
        return res.status(400).json({ error: 'Credenciais inválidas.' });

    const user = await db.get('SELECT * FROM users WHERE lower(email) = ?', [email.trim().toLowerCase()]);
    const valid = await bcrypt.compare(password, user?.password_hash || DUMMY_HASH);
    if (!user || !valid) return res.status(401).json({ error: 'Credenciais inválidas.' });

    const company = await db.get('SELECT trial_ends_at FROM companies WHERE id = ?', [user.company_id]);
    res.json({ token: signToken(user), user: publicUser(user), trial_ends_at: company?.trial_ends_at ?? null });
});

/** Estado atual da conta: a tela não deve confiar em valores antigos do navegador. */
router.get('/me', requireAuth, (req, res) => {
    const { id, name, email, companyId, isMaster, trialEndsAt } = req.user;
    res.json({ user: { id, name, email, company_id: companyId, isAdmin: isMaster }, trial_ends_at: trialEndsAt });
});

module.exports = router;
