const io = require('socket.io-client');
const socket = io('http://localhost:3001', { auth: { token: process.env.MULTBOT_TOKEN } });

console.log('Validando conexão para Reset de Fábrica...');

socket.on('connect', () => {
    console.log('Conectado ao servidor. Enviando comando de reset...');
    socket.emit('system:factoryReset');
});

socket.on('system:factoryReset:success', () => {
    console.log('✅ SUCESSO: O sistema foi resetado e todos os dados foram apagados.');
    console.log('O servidor deve reiniciar ou desligar em breve.');
    process.exit(0);
});

socket.on('system:factoryReset:error', (err) => {
    console.error('❌ ERRO:', err);
    process.exit(1);
});

// Timeout de segurança
setTimeout(() => {
    console.log('⚠️ Timeout: Servidor não respondeu. Pode estar desligado ou travado.');
    process.exit(1);
}, 5000);
