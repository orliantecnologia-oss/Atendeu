const { GoogleGenerativeAI } = require('@google/generative-ai');
require('dotenv').config();

const apiKey = process.env.GEMINI_API_KEY;

if (!apiKey) {
    console.error('API Key not found in environment variables.');
    process.exit(1);
}

const genAI = new GoogleGenerativeAI(apiKey);

async function test() {
    try {
        console.log('Testing Gemini API...');
        // Test with a very standard model first
        const model = genAI.getGenerativeModel({ model: 'gemini-pro' });
        const result = await model.generateContent('Hello, are you working?');
        console.log('Response from gemini-pro:', result.response.text());
        return;
    } catch (e) {
        console.error('Failed with gemini-pro:', e.message);
    }

    try {
        console.log('Testing gemini-1.5-flash...');
        const model = genAI.getGenerativeModel({ model: 'gemini-1.5-flash' });
        const result = await model.generateContent('Hello?');
        console.log('Response from gemini-1.5-flash:', result.response.text());
    } catch (e) {
        console.error('Failed with gemini-1.5-flash:', e.message);
    }
}

test();
