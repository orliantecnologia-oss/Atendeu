/**
 * Configuração central. Deve ser o primeiro módulo local carregado.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

require('dotenv').config({ path: path.resolve(__dirname, '.env'), quiet: true });

// Desktop: o Electron sobe o servidor só para a própria máquina.
const IS_DESKTOP = process.env.MULTBOT_DESKTOP === '1';

// VPS costuma rodar em UTC; sem isso a agenda e os relatórios ficam 3h adiantados.
if (!process.env.TZ && !IS_DESKTOP) process.env.TZ = 'America/Sao_Paulo';

const DATA_DIR = process.env.USER_DATA_PATH || __dirname;
fs.mkdirSync(DATA_DIR, { recursive: true });

// Segredo que já foi publicado em versões antigas: qualquer pessoa poderia forjar tokens com ele.
const LEAKED_SECRETS = new Set(['multbot_super_secret_key_2026']);

function loadJwtSecret() {
    const fromEnv = process.env.JWT_SECRET;
    if (fromEnv && !LEAKED_SECRETS.has(fromEnv)) {
        if (fromEnv.length < 32) throw new Error('JWT_SECRET precisa ter ao menos 32 caracteres.');
        return fromEnv;
    }
    const file = path.join(DATA_DIR, '.jwt_secret');
    if (fs.existsSync(file)) {
        const saved = fs.readFileSync(file, 'utf8').trim();
        if (saved.length >= 32) return saved;
    }
    const secret = crypto.randomBytes(48).toString('hex');
    fs.writeFileSync(file, secret, { mode: 0o600 });
    return secret;
}

module.exports = {
    IS_DESKTOP,
    DATA_DIR,
    PORT: Number(process.env.PORT) || 3001,
    // Atrás do Nginx (ou no desktop) não há motivo para expor a porta na rede.
    HOST: process.env.HOST || (IS_DESKTOP ? '127.0.0.1' : '0.0.0.0'),
    JWT_SECRET: loadJwtSecret(),
    MASTER_ADMIN_EMAIL: (process.env.MASTER_ADMIN_EMAIL || 'conectacamposrj@gmail.com').trim().toLowerCase(),
    ALLOWED_ORIGINS: (process.env.ALLOWED_ORIGINS || '')
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean),
    ALLOW_PRIVATE_URLS: IS_DESKTOP || process.env.ALLOW_PRIVATE_URLS === 'true',
    CERTS_DIR: process.env.USER_DATA_PATH ? path.join(DATA_DIR, 'certs') : path.join(__dirname, 'certs'),
    AI_MODEL: process.env.AI_MODEL || 'google/gemini-3.1-flash-lite',
    AI_FALLBACK_MODELS: (process.env.AI_FALLBACK_MODELS || '~deepseek/deepseek-flash-latest,~anthropic/claude-haiku-latest')
        .split(',')
        .map((m) => m.trim())
        .filter(Boolean),
    AI_AUDIO_MODEL: process.env.AI_AUDIO_MODEL || 'google/gemini-3.1-flash-lite'
};
