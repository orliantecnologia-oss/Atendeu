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
try {
    process.loadEnvFile(path.join(DATA_DIR, '.env'));
} catch {
    /* opcional */
}

// Máquinas na nuvem usam UTC; sem isto a agenda e os avisos ficariam 3 h adiantados.
const DEFAULT_TZ = 'America/Sao_Paulo';
if (/^(Etc\/)?(UTC|GMT)$/i.test(Intl.DateTimeFormat().resolvedOptions().timeZone)) {
    process.env.TZ = process.env.MULTBOT_TZ || DEFAULT_TZ;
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

module.exports = {
    DATA_DIR,
    VERSION: require('./package.json').version,
    PORT: Number(process.env.PORT) || 3701,
    // O painel dá acesso ao WhatsApp inteiro: só a própria máquina o alcança.
    HOST: process.env.HOST || '127.0.0.1',
    // Quem consegue ler este arquivo (o dono da máquina e o agente dele) opera o bot pela linha de comando.
    LOCAL_KEY: secret('.chave_local'),
    // A do Espaço do Muse só abre as operações do painel. Uma cópia fica em ~/workspace, onde o Espaço consegue ler.
    SPACE_KEY: secret('.chave_espaco'),
    ALLOW_PRIVATE_URLS: process.env.ALLOW_PRIVATE_URLS === 'true'
};
