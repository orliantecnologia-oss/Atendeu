/**
 * WebhookDispatcher — Dispara webhooks com fila, retry e backoff exponencial.
 * Persiste a fila no SQLite para não perder eventos em caso de reinicialização.
 */

const axios = require('axios');
const crypto = require('crypto');
const { assertSafeUrl } = require('../utils/netGuard');

const MAX_RETRIES = 4;
const BACKOFF_BASE_MS = 2000; // 2s, 4s, 8s, 16s
const PROCESSING_INTERVAL_MS = 5000; // Verificar fila a cada 5s

class WebhookDispatcher {
    constructor(db) {
        this.db = db;
        this._ensureTable().then(() => this._startProcessingLoop());
    }

    async _ensureTable() {
        await this.db.run(`
            CREATE TABLE IF NOT EXISTS webhook_queue (
                id          INTEGER PRIMARY KEY AUTOINCREMENT,
                url         TEXT    NOT NULL,
                api_key     TEXT,
                payload     TEXT    NOT NULL,
                attempts    INTEGER DEFAULT 0,
                status      TEXT    DEFAULT 'pending', -- pending | delivered | failed
                last_error  TEXT,
                created_at  INTEGER DEFAULT (strftime('%s','now')),
                next_retry  INTEGER DEFAULT 0
            )
        `);
    }

    /**
     * Enfileira um novo evento de webhook. Disparo é assíncrono.
     */
    async enqueue(url, payload, apiKey = '') {
        if (!url) return;
        await this.db.run(
            `INSERT INTO webhook_queue (url, api_key, payload, next_retry) VALUES (?, ?, ?, ?)`,
            [url, apiKey, JSON.stringify(payload), Date.now()]
        );
    }

    _startProcessingLoop() {
        setInterval(() => this._processQueue(), PROCESSING_INTERVAL_MS).unref();
        // Processa imediatamente na inicialização (itens pendentes de antes)
        setTimeout(() => this._processQueue(), 2000);
    }

    async _processQueue() {
        if (this.processing) return; // evita entregar o mesmo evento duas vezes
        this.processing = true;
        try {
            await this.db.run("DELETE FROM webhook_queue WHERE status != 'pending' AND created_at < strftime('%s','now') - 604800");
            const now = Date.now();
            const items = await this.db.all(
                `SELECT * FROM webhook_queue
                 WHERE status = 'pending' AND next_retry <= ?
                 ORDER BY created_at ASC LIMIT 20`,
                [now]
            );

            await Promise.all(items.map((item) => this._dispatch(item)));
        } catch (err) {
            console.error('[WebhookDispatcher] Erro ao processar fila:', err.message);
        } finally {
            this.processing = false;
        }
    }

    async _dispatch(item) {
        try {
            const url = await assertSafeUrl(item.url);
            await axios.post(url, item.payload, {
                maxRedirects: 0,
                headers: {
                    'Content-Type': 'application/json',
                    'X-API-KEY': item.api_key || '',
                    // Permite ao destino confirmar que o evento veio daqui e não foi alterado.
                    'X-Webhook-Signature': `sha256=${crypto.createHmac('sha256', item.api_key || '').update(item.payload).digest('hex')}`,
                    'X-Webhook-Source': 'MultBot-Engine-v1'
                },
                timeout: 8000
            });

            // Sucesso: marcar como entregue
            await this.db.run(
                `UPDATE webhook_queue SET status = 'delivered', last_error = NULL WHERE id = ?`,
                [item.id]
            );

        } catch (err) {
            const newAttempts = item.attempts + 1;
            const message = err.message || 'Unknown error';

            if (newAttempts >= MAX_RETRIES) {
                // Falha definitiva
                await this.db.run(
                    `UPDATE webhook_queue SET status = 'failed', attempts = ?, last_error = ? WHERE id = ?`,
                    [newAttempts, message, item.id]
                );
                console.error(`[WebhookDispatcher] Webhook falhou definitivamente após ${MAX_RETRIES} tentativas. URL: ${item.url}`);
            } else {
                // Backoff exponencial: 2s * 2^tentativa
                const backoff = BACKOFF_BASE_MS * Math.pow(2, newAttempts);
                const nextRetry = Date.now() + backoff;

                await this.db.run(
                    `UPDATE webhook_queue SET attempts = ?, last_error = ?, next_retry = ? WHERE id = ?`,
                    [newAttempts, message, nextRetry, item.id]
                );
                console.warn(`[WebhookDispatcher] Tentativa ${newAttempts}/${MAX_RETRIES} falhou. Próxima em ${backoff / 1000}s. URL: ${item.url}`);
            }
        }
    }

    /**
     * Retorna estatísticas da fila para o health check.
     */
    async getStats() {
        const rows = await this.db.all(
            `SELECT status, COUNT(*) as count FROM webhook_queue GROUP BY status`
        );
        const stats = { pending: 0, delivered: 0, failed: 0 };
        for (const row of rows) {
            stats[row.status] = row.count;
        }
        return stats;
    }
}

// Singleton — exporta uma instância única
let instance = null;

module.exports = {
    init(db) {
        if (!instance) {
            instance = new WebhookDispatcher(db);
            console.log('[WebhookDispatcher] Inicializado.');
        }
        return instance;
    },

    getInstance() {
        return instance;
    },

    /**
     * Helper para uso direto: enfileira sem precisar importar o dispatcher.
     */
    async dispatch(url, payload, apiKey) {
        if (instance) {
            await instance.enqueue(url, payload, apiKey);
        }
    }
};
