/** Avisa outros sistemas (webhooks). A fila fica no banco: uma queda não perde eventos. */
const { createHmac } = require('crypto');
const db = require('../db/database');
const { assertSafeUrl } = require('../utils/netGuard');

const MAX_ATTEMPTS = 4;
const BACKOFF_MS = 4000; // 8 s, 16 s, 32 s
const KEEP_SECONDS = 7 * 86400;

let busy = false;

async function dispatch(url, payload, apiKey = '') {
    if (!url) return;
    await db.run('INSERT INTO webhook_queue (url, api_key, payload, next_retry) VALUES (?, ?, ?, ?)', [url, apiKey, JSON.stringify(payload), Date.now()]);
}

async function deliver(item) {
    try {
        const response = await fetch(await assertSafeUrl(item.url), {
            method: 'POST',
            body: item.payload,
            redirect: 'error',
            headers: {
                'Content-Type': 'application/json',
                'X-API-KEY': item.api_key || '',
                // Permite ao destino confirmar que o evento veio daqui e não foi alterado.
                'X-Webhook-Signature': `sha256=${createHmac('sha256', item.api_key || '').update(item.payload).digest('hex')}`,
                'X-Webhook-Source': 'MultBot'
            },
            signal: AbortSignal.timeout(8000)
        });
        await response.body?.cancel();
        if (!response.ok) throw new Error(`o endereço respondeu ${response.status}`);
        await db.run("UPDATE webhook_queue SET status = 'delivered', last_error = NULL WHERE id = ?", [item.id]);
    } catch (err) {
        const attempts = item.attempts + 1;
        const done = attempts >= MAX_ATTEMPTS;
        await db.run('UPDATE webhook_queue SET status = ?, attempts = ?, last_error = ?, next_retry = ? WHERE id = ?', [
            done ? 'failed' : 'pending', attempts, err.message, Date.now() + BACKOFF_MS * 2 ** attempts, item.id
        ]);
        if (done) console.error(`[Webhook] Desisti depois de ${MAX_ATTEMPTS} tentativas: ${err.message}`);
    }
}

async function process() {
    if (busy) return; // evita entregar o mesmo evento duas vezes
    busy = true;
    try {
        await db.run("DELETE FROM webhook_queue WHERE status != 'pending' AND created_at < strftime('%s','now') - ?", [KEEP_SECONDS]);
        const items = await db.all("SELECT * FROM webhook_queue WHERE status = 'pending' AND next_retry <= ? ORDER BY id LIMIT 20", [Date.now()]);
        await Promise.all(items.map(deliver));
    } catch (err) {
        console.error('[Webhook]', err.message);
    } finally {
        busy = false;
    }
}

module.exports = { dispatch, process };
