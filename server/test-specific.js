const { GoogleGenerativeAI } = require('@google/generative-ai');

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
    console.error('No API KEY');
    process.exit(1);
}

const genAI = new GoogleGenerativeAI(apiKey);

async function list() {
    try {
        console.log('Listing models...');
        // Hack to access the model manager directly if possible, or try a known workaround
        // The SDK doesn't expose listModels directly on genAI instance usually,
        // but we can try to fetch the list via REST if SDK fails or check SDK docs.
        // Actually, let's try a different approach: simply try 'gemini-1.0-pro' which is the specific version.

        const model = genAI.getGenerativeModel({ model: 'gemini-1.0-pro' });
        const result = await model.generateContent('Test');
        console.log('gemini-1.0-pro worked:', result.response.text());
    } catch (e) {
        console.error('gemini-1.0-pro failed:', e.message);
    }
}

list();
