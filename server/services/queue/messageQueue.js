const RETRY_DELAY_MS = 5000;
const MAX_RETRIES = 3;

/**
 * Fila com ordem garantida por conversa e várias conversas em paralelo.
 * Antes havia uma fila única: um limite de uso em um cliente parava o atendimento de todos.
 */
class MessageQueue {
    constructor({ concurrency = 8, retryDelay = RETRY_DELAY_MS } = {}) {
        this.concurrency = concurrency;
        this.retryDelay = retryDelay;
        this.lanes = new Map();
        this.running = 0;
        this.waiting = [];
    }

    add(task, { chatId = 'default' } = {}) {
        const previous = this.lanes.get(chatId) || Promise.resolve();
        const current = previous.catch(() => {}).then(() => this.runWithRetry(task));
        this.lanes.set(chatId, current);
        const cleanup = () => {
            if (this.lanes.get(chatId) === current) this.lanes.delete(chatId);
        };
        current.then(cleanup, cleanup);
        return current;
    }

    async acquire() {
        if (this.running < this.concurrency) {
            this.running++;
            return;
        }
        await new Promise((resolve) => this.waiting.push(resolve)); // herda a vaga de quem liberou
    }

    release() {
        const next = this.waiting.shift();
        if (next) next();
        else this.running--;
    }

    async runWithRetry(task) {
        for (let attempt = 0; ; attempt++) {
            await this.acquire();
            try {
                return await task();
            } catch (err) {
                const retryable = err.status === 429 || err.status >= 500 || err.message.includes('429');
                if (!retryable || attempt >= MAX_RETRIES) throw err;
            } finally {
                this.release();
            }
            await new Promise((resolve) => setTimeout(resolve, this.retryDelay * (attempt + 1)));
        }
    }
}

module.exports = new MessageQueue();
module.exports.MessageQueue = MessageQueue;
