const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const db = require('../db/database');
const { JWT_SECRET } = require('../config');

class AuthError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

/** Muda junto com a senha: trocar a senha derruba quem já tinha entrado. */
const passwordMark = (user) => crypto.createHash('sha256').update(user.password_hash).digest('hex').slice(0, 16);

const signToken = (user) => jwt.sign({ userId: user.id, mark: passwordMark(user) }, JWT_SECRET, { expiresIn: '30d' });

/** Valida o token e carrega o usuário. Usado pela API e pelo Socket.IO. */
async function authenticate(token) {
    if (!token) throw new AuthError(401, 'Entre no painel para continuar.');
    let decoded;
    try {
        decoded = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
    } catch (err) {
        throw new AuthError(401, err.name === 'TokenExpiredError' ? 'Seu acesso expirou. Entre de novo.' : 'Acesso inválido.');
    }
    const user = await db.get('SELECT * FROM users WHERE id = ?', [decoded.userId]);
    if (!user || decoded.mark !== passwordMark(user)) throw new AuthError(401, 'Seu acesso expirou. Entre de novo.');
    return { id: user.id, name: user.name, companyId: user.company_id };
}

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

module.exports = { authenticate, requireAuth, signToken, AuthError };
