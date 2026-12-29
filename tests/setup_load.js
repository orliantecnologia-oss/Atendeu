// Removed require('node-fetch'); native fetch is available in Node 18+

const API_KEY = process.env.OPENROUTER_API_KEY;
const TOKEN = process.env.MULTBOT_TOKEN; // token de login do painel
const BASE_URL = 'http://localhost:3001/api';
const SESSION_ID = 'stress-test-session';

async function setup() {
    console.log('Creating Stress Test Session...');

    // 1. Create Session
    try {
        const res = await fetch(`${BASE_URL}/sessions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
            body: JSON.stringify({ id: SESSION_ID })
        });

        if (res.ok) console.log('Session Created/Existed.');
        else console.log('Session Create Failed:', await res.text());

        // 2. Configure Session with Key
        const configRes = await fetch(`${BASE_URL}/sessions/${SESSION_ID}/config`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
            body: JSON.stringify({
                apiKey: API_KEY,
                model: 'openai/gpt-4o-mini' // or generic
            })
        });

        if (configRes.ok) console.log('Session Configured with API Key.');
        else console.log('Session Config Failed:', await configRes.text());
    } catch (e) {
        console.error('Setup Error:', e);
    }
}

setup();
