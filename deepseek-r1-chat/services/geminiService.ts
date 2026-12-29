import { MODEL_NAME, INITIAL_SYSTEM_INSTRUCTION } from '../constants';
import { Message } from '../types';

// Helper to parse OpenAI-compatible SSE streams
async function* streamOpenRouter(apiKey: string, messages: { role: string; content: string }[]): AsyncIterable<string> {
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${apiKey}`,
            'HTTP-Referer': window.location.origin,
            'X-Title': 'DeepSeek Client',
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            model: MODEL_NAME,
            messages: messages,
            stream: true
        })
    });

    if (!response.ok) {
        const errorBody = await response.text();
        throw new Error(`API Error: ${response.status} - ${errorBody}`);
    }

    if (!response.body) throw new Error('No response body');

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || ''; // Keep the incomplete line in buffer

        for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith('data: ')) continue;

            const dataStr = trimmed.slice(6); // Remove "data: "
            if (dataStr === '[DONE]') return;

            try {
                const json = JSON.parse(dataStr);
                const content = json.choices?.[0]?.delta?.content;
                if (content) {
                    yield content;
                }
            } catch (e) {
                console.warn('Failed to parse SSE line', e);
            }
        }
    }
}

export const sendMessageStream = async (
    apiKey: string,
    history: Message[],
    newMessage: string
): Promise<AsyncIterable<string>> => {
    // Construct the full conversation history for the API
    // 1. Prepend System Instruction
    // 2. Map internal 'model' role to API standard 'assistant'
    // 3. Add new user message
    const messages = [
        { role: 'system', content: INITIAL_SYSTEM_INSTRUCTION },
        ...history.map((m) => ({
            role: m.role === 'model' ? 'assistant' : m.role,
            content: m.content
        })),
        { role: 'user', content: newMessage }
    ];

    return streamOpenRouter(apiKey, messages);
};
