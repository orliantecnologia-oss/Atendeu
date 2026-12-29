const chatHistory = require('./storage/chatHistory');
const knowledgeBase = require('./knowledgeBase');
const crmService = require('./crmService');
const openRouter = require('./ai/openrouter');
const notesService = require('./notesService');
const aiUsage = require('./aiUsage');

/**
 * Copiloto do atendente: resume a conversa e propõe a próxima resposta.
 * Nada é enviado ao cliente; o texto vai para o campo de digitação para revisão.
 */
async function assist(config, chatId) {
    const history = await chatHistory.getHistory(config.id, chatId, 30);
    if (!history.length) throw Object.assign(new Error('Ainda não há mensagens nesta conversa.'), { status: 400 });

    const lastQuestions = history.filter((m) => m.role === 'user').slice(-3).map((m) => m.content).join('\n');
    const lead = await crmService.getLead(config.id, chatId);
    const knowledge = knowledgeBase.getRelevantContext(config.id, lastQuestions);

    const notes = await notesService.forPrompt(config.id, chatId);

    const result = await openRouter.generateJson(
        `Você ajuda um atendente humano no WhatsApp. Empresa: ${config.objective || config.name}
Tom desejado: ${config.tone || 'cordial e direto'}
${config.restrictions ? `Restrições: ${config.restrictions}\n` : ''}Cliente: ${lead?.name || 'desconhecido'}

${notes ? `MEMÓRIA DO CLIENTE:\n${notes}\n\n` : ''}BASE DE CONHECIMENTO:
${knowledge || '(sem trechos relevantes)'}

CONVERSA:
${history.map((m) => `${m.role === 'user' ? 'Cliente' : 'Atendente'}: ${m.content}`).join('\n')}

Responda em JSON:
{"summary":"o que o cliente quer e o que falta resolver, em até 2 frases",
 "suggestion":"próxima mensagem para o cliente, pronta para enviar, sem inventar preços ou prazos",
 "next_step":"ação recomendada ao atendente em até 8 palavras"}`,
        config.apiKey,
        { model: config.model, maxTokens: 600, temperature: 0.4, track: aiUsage.track(config, 'copilot') }
    );
    return {
        summary: String(result.summary || ''),
        suggestion: String(result.suggestion || ''),
        nextStep: String(result.next_step || '')
    };
}

module.exports = { assist };
