try {
    console.log('Tentando importar messageHandler...');
    const { handleMessage } = require('./services/baileys/messageHandler');
    console.log('Importação do messageHandler SUCESSO. Tipo:', typeof handleMessage);
} catch (e) {
    console.error('ERRO FATAL ao importar messageHandler:');
    console.error(e);
}

try {
    console.log('Tentando importar sessionManager...');
    const SessionManager = require('./services/sessionManager');
    console.log('Importação do sessionManager SUCESSO.');
} catch (e) {
    console.error('ERRO FATAL ao importar sessionManager:');
    console.error(e);
}
