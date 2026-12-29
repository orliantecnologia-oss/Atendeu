const { GoogleGenerativeAI } = require('@google/generative-ai');
const fs = require('fs');

// Load config
const config = JSON.parse(fs.readFileSync('bot.config.json', 'utf8'));
const apiKey = config.apiKey;

if (!apiKey) {
    console.error('API Key not found in bot.config.json');
    process.exit(1);
}

console.log('API Key encontrada:', apiKey.substring(0, 10) + '...');

const genAI = new GoogleGenerativeAI(apiKey);

async function test() {
    try {
        console.log('\n🧪 Testando Gemini API com gemini-2.0-flash...');
        const model = genAI.getGenerativeModel({ model: 'gemini-2.0-flash' });

        const systemPrompt = `🇧🇷 REGRA FUNDAMENTAL: Você DEVE SEMPRE responder EXCLUSIVAMENTE em Português do Brasil (PT-BR).`;

        const chat = model.startChat({
            history: [
                {
                    role: 'user',
                    parts: [{ text: `Instruções do Sistema: ${systemPrompt}` }]
                },
                {
                    role: 'model',
                    parts: [{ text: 'Entendido. Seguirei essas instruções.' }]
                }
            ]
        });

        const result = await chat.sendMessage('Hello, how are you?');
        const response = await result.response;
        const text = response.text();

        console.log('\n✅ Resposta do Gemini:');
        console.log(text);
        console.log('\n🎉 API está funcionando corretamente!');
    } catch (error) {
        console.error('\n❌ Erro ao testar Gemini API:');
        console.error('Message:', error.message);
        console.error('Stack:', error.stack);
        if (error.response) {
            console.error('Response:', error.response);
        }
    }
}

test();
