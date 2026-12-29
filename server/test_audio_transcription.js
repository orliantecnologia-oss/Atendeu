const fs = require('fs');
const path = require('path');
const transcriptionService = require('./services/ai/transcription');

async function testTranscription() {
    console.log('--- Iniciando Teste de Transcrição Whisper ---');

    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) return console.error('Defina OPENROUTER_API_KEY.');

    // 1. Verificar configuração do serviço
    try {
        transcriptionService.initialize(apiKey);
        console.log('Serviço inicializado com sucesso.');
    } catch (e) {
        console.error('Erro ao inicializar:', e);
        return;
    }

    // 2. Procurar arquivo de áudio para teste
    const tempDir = path.join(__dirname, 'temp');
    if (!fs.existsSync(tempDir)) {
        fs.mkdirSync(tempDir, { recursive: true });
    }

    const testFile = path.join(tempDir, 'test_audio.ogg');

    // Create a dummy file just to see if the API rejects it correctly or if it crashes locally
    if (!fs.existsSync(testFile)) {
        console.log('Arquivo de teste não encontrado. Criando um arquivo dummy para teste de conexão...');
        fs.writeFileSync(testFile, 'dummy audio content');
    }

    console.log(`Testando com arquivo: ${testFile}`);

    // 3. Executar transcrição
    try {
        console.log('\nEnviando para API do Whisper/OpenRouter/Groq...');
        console.time('Tempo de resposta');
        const text = await transcriptionService.transcribe(testFile);
        console.timeEnd('Tempo de resposta');

        console.log('\n✅ SUCESSO!');
        console.log('Texto transcrito:', text);
    } catch (error) {
        console.timeEnd('Tempo de resposta');
        console.error('\n❌ ERRO NA TRANSCRIÇÃO:');
        console.error(error.message);
        if (error.response) {
            console.error('Detalhes da API:', error.response.data);
        }
    }
}

testTranscription();
