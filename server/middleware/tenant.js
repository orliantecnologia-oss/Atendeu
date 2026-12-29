const jwt = require('jsonwebtoken');
const db = require('../db/database');
const { JWT_SECRET, MASTER_ADMIN_EMAIL } = require('../config');

class AuthError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

/** Valida o token e carrega o usuário. Usado pela API e pelo Socket.IO. */
async function authenticate(token) {
    if (!token) throw new AuthError(401, 'Token de autenticação não fornecido.');

    let decoded;
    try {
        decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
    } catch (err) {
        throw new AuthError(401, err.name === 'TokenExpiredError' ? 'Sessão expirada. Refaça o login.' : 'Autenticação inválida.');
    }

    const user = await db.get('SELECT id, name, email, company_id FROM users WHERE id = ?', [decoded.userId]);
    if (!user) throw new AuthError(401, 'Usuário não encontrado.');

    const company = await db.get('SELECT trial_ends_at, status FROM companies WHERE id = ?', [user.company_id]);
    const isMaster = user.email.toLowerCase() === MASTER_ADMIN_EMAIL;

    if (!isMaster) {
        if (!company) throw new AuthError(401, 'Empresa não encontrada ou excluída.');
        if (company.status !== 'active') throw new AuthError(403, 'Conta suspensa ou inativa.');
    }

    return {
        id: user.id,
        name: user.name,
        email: user.email,
        companyId: user.company_id,
        isMaster,
        trialEndsAt: company?.trial_ends_at ?? null,
        expired: !isMaster && company.trial_ends_at < Date.now()
    };
}

/** Exige login, mesmo com a assinatura vencida (telas de conta e pagamento). */
async function requireAuth(req, res, next) {
    try {
        const [scheme, token] = (req.headers.authorization || '').split(' ');
        req.user = await authenticate(scheme === 'Bearer' ? token : null);
    } catch (err) {
        if (!(err instanceof AuthError)) return next(err);
        return res.status(err.status).json({ error: err.message });
    }
    next();
}

/** Bloqueia quem está com a assinatura vencida. Usar depois de requireAuth. */
function requireActivePlan(req, res, next) {
    if (req.user.expired) {
        return res.status(402).json({
            error: 'Assinatura Expirada',
            message: 'Seu período de teste ou assinatura chegou ao fim.',
            paywall: true
        });
    }
    next();
}

module.exports = { authenticate, requireAuth, requireActivePlan, AuthError };
