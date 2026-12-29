const Groq = require('groq-sdk');
require('dotenv').config({ path: '../.env.local' }); // Tenta carregar do env local se existir

const apiKey = process.env.GROQ_API_KEY || process.env.VITE_GROQ_API_KEY;

if (!apiKey || apiKey.includes('PLACEHOLDER')) {
    console.error('ERRO: API Key da Groq não encontrada ou é um placeholder.');
    console.log('Por favor, configure GROQ_API_KEY no arquivo .env.local');
    process.exit(1);
}

const groq = new Groq({ apiKey });

async function testConnection() {
    console.log('Iniciando teste de conexão com Groq...');
    console.log('Modelo: llama-3.3-70b-versatile');

    try {
        const completion = await groq.chat.completions.create({
            messages: [
                {
                    role: 'system',
                    content: 'Responda sempre em Português do Brasil.'
                },
                {
                    role: 'user',
                    content: 'Olá! Quem é você?'
                }
            ],
            model: 'llama-3.3-70b-versatile'
        });

        console.log('\n--- Resposta da Groq ---');
        console.log(completion.choices[0]?.message?.content);
        console.log('------------------------\n');
        console.log('Teste concluído com sucesso!');
    } catch (error) {
        console.error('Erro ao conectar com Groq:', error.message);
        if (error.error && error.error.code === 'invalid_api_key') {
            console.error('Verifique se sua API Key está correta.');
        }
    }
}

testConnection();
