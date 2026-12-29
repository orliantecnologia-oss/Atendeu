/**
 * Configuração central. Deve ser o primeiro módulo local carregado.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

// Fora da pasta do programa: atualizar ou reinstalar não apaga conversas nem o vínculo com o WhatsApp.
const DATA_DIR = path.resolve(process.env.USER_DATA_PATH || path.join(os.homedir(), '.multbot'));
fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });

require('dotenv').config({ path: path.join(DATA_DIR, '.env'), quiet: true });

// Máquinas na nuvem usam UTC; sem isto a agenda e os avisos ficariam 3 h adiantados.
if (/^(Etc\/)?(UTC|GMT)$/i.test(Intl.DateTimeFormat().resolvedOptions().timeZone)) {
    process.env.TZ = process.env.MULTBOT_TZ || 'America/Sao_Paulo';
}

/** Segredo criado na primeira execução e guardado só para o usuário do sistema. */
function secret(name) {
    const file = path.join(DATA_DIR, name);
    if (fs.existsSync(file)) {
        const saved = fs.readFileSync(file, 'utf8').trim();
        if (saved.length >= 32) return saved;
    }
    const value = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(file, value, { mode: 0o600 });
    return value;
}

const list = (value) =>
    value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);

module.exports = {
    DATA_DIR,
    VERSION: require('./package.json').version,
    PORT: Number(process.env.PORT) || 3701,
    // O painel dá acesso ao WhatsApp inteiro: só a própria máquina o alcança.
    HOST: process.env.HOST || '127.0.0.1',
    JWT_SECRET: secret('.jwt_secret'),
    // Quem consegue ler este arquivo (o dono da máquina e o agente dele) opera o bot pela linha de comando.
    LOCAL_KEY: secret('.chave_local'),
    // A do Espaço do Muse só abre as operações do painel. Uma cópia fica em ~/workspace, onde o Espaço consegue ler.
    SPACE_KEY: secret('.chave_espaco'),
    ALLOWED_ORIGINS: list(process.env.ALLOWED_ORIGINS || ''),
    ALLOW_PRIVATE_URLS: process.env.ALLOW_PRIVATE_URLS === 'true',
    // Só para quem escolher a OpenRouter no lugar do agente.
    AI_MODEL: process.env.AI_MODEL || 'google/gemini-3.1-flash-lite',
    AI_FALLBACK_MODELS: list(process.env.AI_FALLBACK_MODELS || '~deepseek/deepseek-flash-latest,~anthropic/claude-haiku-latest'),
    AI_AUDIO_MODEL: process.env.AI_AUDIO_MODEL || 'google/gemini-3.1-flash-lite'
};
