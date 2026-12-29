/** Usar depois de requireAuth: o papel vem do banco, nunca do conteúdo do token. */
module.exports = (req, res, next) => {
    if (!req.user?.isMaster) {
        return res.status(403).json({ error: 'Acesso negado. Apenas o Master Admin pode acessar esta rota.' });
    }
    next();
};
