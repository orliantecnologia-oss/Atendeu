const crypto = require('crypto');
const express = require('express');
const { LOCAL_KEY, SPACE_KEY } = require('../config');
const { authenticate } = require('../middleware/tenant');

const hash = (text) => crypto.createHash('sha256').update(String(text || '')).digest();
const EXPECTED = hash(LOCAL_KEY);
const EXPECTED_SPACE = hash(SPACE_KEY);
const hasLocalKey = (req) => crypto.timingSafeEqual(hash(req.headers['x-multbot-chave']), EXPECTED);
const hasSpaceKey = (req) => crypto.timingSafeEqual(hash(req.headers['x-multbot-chave']), EXPECTED_SPACE);

/** Rotas do Muse. A chave local prova que quem chama consegue ler os arquivos do dono nesta máquina. */
module.exports = ({ commands, panel, isReady, shutdown }) => {
    const router = express.Router();
    router.use(express.json({ limit: '200kb' }));

    router.post('/', async (req, res) => {
        if (!hasLocalKey(req)) return res.status(401).json({ error: 'Chave local inválida.' });
        if (!isReady()) return res.status(503).json({ error: 'Iniciando.' });
        const { comando, args, entrada, arquivos } = req.body || {};
        if (comando === 'parar') {
            res.json({ codigo: 0, texto: 'MultBot parado.' });
            return setTimeout(shutdown, 100);
        }
        res.json(await commands(comando, Array.isArray(args) ? args : [], entrada, Array.isArray(arquivos) ? arquivos : []));
    });

    router.post('/painel', async (req, res) => {
        if (!hasLocalKey(req) && !hasSpaceKey(req)) {
            try {
                await authenticate((req.headers.authorization || '').replace(/^Bearer /, ''));
            } catch (err) {
                return res.status(401).json({ error: err.message });
            }
        }
        if (!isReady()) return res.status(503).json({ error: 'O MultBot está iniciando.' });
        res.json(await panel(String(req.body?.op || 'estado'), req.body?.args));
    });

    return router;
};
