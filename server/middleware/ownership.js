const db = require('../db/database');

/**
 * Confere se o registro citado na rota pertence a uma sessão que o usuário pode acessar.
 * `table` vem sempre do código, nunca da requisição.
 */
module.exports = (sessionManager, table, param = 'id') => async (req, res, next) => {
    const row = await db.get(`SELECT session_id FROM ${table} WHERE id = ?`, [req.params[param]]);
    const allowed =
        row && sessionManager.canAccess(req.user, row.session_id) && (!req.sessionId || req.sessionId === row.session_id);
    if (!allowed) return res.status(404).json({ error: 'Registro não encontrado.' });
    next();
};
