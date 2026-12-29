/**
 * Garante que a sessão de WhatsApp da rota pertence à empresa do usuário logado.
 * Responde 404 também para sessões de terceiros, para não revelar que elas existem.
 */
module.exports = (sessionManager, getId = (req) => req.params.sessionId) => (req, res, next) => {
    const sessionId = getId(req);
    if (!sessionId || !sessionManager.canAccess(req.user, sessionId)) {
        return res.status(404).json({ error: 'Sessão não encontrada.' });
    }
    req.sessionId = sessionId;
    next();
};
