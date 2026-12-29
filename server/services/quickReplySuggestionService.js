const db = require('../db/database');
const quickReplyService = require('./quickReplyService');

const openRouter = require('./ai/openrouter');
const aiUsage = require('./aiUsage');

class QuickReplySuggestionService {
    constructor() {
        this.cache = new Map();
        this.cacheDuration = 30000; // 30 seconds
    }

    /**
     * Get AI-powered suggestions based on conversation context
     */
    async getSuggestions(companyId, config, chatId, limit = 3) {
        const sessionId = config.id;
        try {
            // Check cache
            const cacheKey = `${chatId}_${sessionId}`;
            const cached = this.cache.get(cacheKey);
            if (cached && Date.now() - cached.timestamp < this.cacheDuration) {
                return cached.suggestions;
            }

            // Get last 5 messages for context
            const messages = await db.all(
                'SELECT role, content FROM messages WHERE session_id = ? AND chat_id = ? ORDER BY timestamp DESC LIMIT 5',
                [sessionId, chatId]
            );

            if (messages.length === 0) {
                return [];
            }

            // Reverse to get chronological order
            messages.reverse();

            // Get all available quick replies
            const allReplies = await quickReplyService.getAllQuickReplies(companyId, sessionId);

            if (allReplies.length === 0) {
                return [];
            }

            // If AI service not available, return most used
            if (!config.apiKey) {
                return allReplies.slice(0, limit);
            }

            // Build context for AI
            const conversationContext = messages
                .map(m => `${m.role === 'user' ? 'Cliente' : 'Assistente'}: ${m.content}`)
                .join('\n');

            const replyOptions = allReplies
                .map((r, i) => `${i + 1}. "${r.title}" - ${r.content.substring(0, 100)}`)
                .join('\n');

            // Ask AI to rank replies
            const prompt = `Você é um assistente inteligente. Analise a conversa abaixo e sugira as ${limit} respostas rápidas mais relevantes da lista fornecida.

CONVERSA RECENTE:
${conversationContext}

RESPOSTAS RÁPIDAS DISPONÍVEIS:
${replyOptions}

INSTRUÇÕES:
1. Analise o contexto da conversa
2. Identifique a intenção/sentimento do cliente
3. Sugira as ${limit} respostas mais relevantes
4. Retorne APENAS os números das respostas, separados por vírgula (ex: 3,7,12)

RESPOSTA (apenas números):`;

            const aiResponse = await openRouter.generateResponse(
                [{ fromMe: false, body: prompt }],
                'Responda somente com números separados por vírgula.',
                config.apiKey,
                { model: config.model, temperature: 0.2, maxTokens: 50, track: aiUsage.track(config, 'copilot') }
            );

            // Parse AI response
            const suggestedIndices = aiResponse
                .trim()
                .split(',')
                .map(n => parseInt(n.trim()) - 1)
                .filter(i => i >= 0 && i < allReplies.length)
                .slice(0, limit);

            const suggestions = suggestedIndices.map(i => allReplies[i]).filter(Boolean);

            // Fallback to most used if AI failed
            if (suggestions.length === 0) {
                suggestions.push(...allReplies.slice(0, limit));
            }

            // Cache result
            this.cache.set(cacheKey, {
                suggestions,
                timestamp: Date.now()
            });

            // Clear old cache entries
            this.cleanCache();

            return suggestions;
        } catch (error) {
            console.error('[QuickReplySuggestionService] Error getting suggestions:', error);

            // Fallback: return most used quick replies
            try {
                const allReplies = await quickReplyService.getAllQuickReplies(companyId, sessionId);
                return allReplies.slice(0, limit);
            } catch (fallbackError) {
                return [];
            }
        }
    }

    /**
     * Clean expired cache entries
     */
    cleanCache() {
        const now = Date.now();
        for (const [key, value] of this.cache.entries()) {
            if (now - value.timestamp > this.cacheDuration) {
                this.cache.delete(key);
            }
        }
    }

    /**
     * Clear all cache
     */
    clearCache() {
        this.cache.clear();
    }
}

module.exports = new QuickReplySuggestionService();
