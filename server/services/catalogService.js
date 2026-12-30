/** Produtos e preços. É daqui, e do que o dono escreveu, que sai todo valor citado pelo Muse. */
const { randomUUID } = require('crypto');
const db = require('../db/database');

const MAX_PRODUCTS = 1000;
const fail = (status, message) => Object.assign(new Error(message), { status });
const clip = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const money = (value) => `R$ ${Number(value).toFixed(2).replace('.', ',')}`;

/** Aceita 1234.5, "1.234,50" e "R$ 35". */
function parsePrice(raw) {
    const text = String(raw ?? '').replace(/[^\d.,]/g, '');
    const value = typeof raw === 'number' ? raw : Number(text.includes(',') ? text.replace(/\./g, '').replace(',', '.') : text);
    if (!(value > 0) || value >= 1e7) throw fail(400, 'Escreva um preço maior que zero, como 35,00.');
    return Math.round(value * 100) / 100;
}

class CatalogService {
    getProducts(sessionId) {
        return db.all(
            `SELECT p.id, p.name, p.description, p.price, p.is_available, c.name AS category FROM catalog_products p
             LEFT JOIN catalog_categories c ON c.id = p.category_id WHERE p.session_id = ? ORDER BY c.display_order, p.display_order, p.name`,
            [sessionId]
        );
    }

    getAvailableProducts(sessionId) {
        return db.all('SELECT * FROM catalog_products WHERE session_id = ? AND is_available = 1 ORDER BY display_order, name LIMIT 200', [sessionId]);
    }

    /** A categoria é só um nome: a que ainda não existe é criada. */
    async categoryId(sessionId, name) {
        const clean = clip(name, 60);
        if (!clean) return null;
        const row = await db.get('SELECT id FROM catalog_categories WHERE session_id = ? AND lower(name) = lower(?)', [sessionId, clean]);
        if (row) return row.id;
        const id = randomUUID();
        await db.run('INSERT INTO catalog_categories (id, session_id, name, display_order) VALUES (?, ?, ?, (SELECT COUNT(*) FROM catalog_categories WHERE session_id = ?))', [
            id, sessionId, clean, sessionId
        ]);
        return id;
    }

    async addProduct(sessionId, { name, description, price, category }) {
        const product = { id: randomUUID(), name: clip(name, 120), price: parsePrice(price) };
        if (!product.name) throw fail(400, 'Escreva o nome do produto ou serviço.');
        const { n } = await db.get('SELECT COUNT(*) AS n FROM catalog_products WHERE session_id = ?', [sessionId]);
        if (n >= MAX_PRODUCTS) throw fail(400, `O catálogo aceita até ${MAX_PRODUCTS} itens.`);
        await db.run('INSERT INTO catalog_products (id, session_id, category_id, name, description, price, display_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
            product.id, sessionId, await this.categoryId(sessionId, category), product.name, clip(description, 300), product.price, n, Date.now()
        ]);
        return product;
    }

    async updateProduct(sessionId, id, data) {
        const changes = {};
        if (data.name !== undefined) changes.name = clip(data.name, 120);
        if (changes.name === '') throw fail(400, 'Escreva o nome do produto ou serviço.');
        if (data.description !== undefined) changes.description = clip(data.description, 300);
        if (data.price !== undefined) changes.price = parsePrice(data.price);
        if (data.category !== undefined) changes.category_id = await this.categoryId(sessionId, data.category);
        if (data.available !== undefined) changes.is_available = data.available ? 1 : 0;
        const fields = Object.keys(changes);
        if (!fields.length) return;
        const { changes: done } = await db.run(`UPDATE catalog_products SET ${fields.map((f) => `${f} = ?`).join(', ')} WHERE id = ? AND session_id = ?`, [...Object.values(changes), id, sessionId]);
        if (!done) throw fail(404, 'Produto não encontrado.');
    }

    async deleteProduct(sessionId, id) {
        const { changes } = await db.run('DELETE FROM catalog_products WHERE id = ? AND session_id = ?', [id, sessionId]);
        if (changes) await db.run('DELETE FROM catalog_variations WHERE product_id = ?', [id]);
    }

    /** O catálogo em texto, como vai para a conversa. */
    async getFormattedCatalog(sessionId) {
        const products = (await this.getProducts(sessionId)).filter((p) => p.is_available);
        if (!products.length) return null;
        const variations = await db.all('SELECT v.* FROM catalog_variations v JOIN catalog_products p ON p.id = v.product_id WHERE p.session_id = ? AND v.is_available = 1 ORDER BY v.name', [sessionId]);
        const lines = [];
        let group = null;
        for (const p of products) {
            const category = p.category || (products.some((x) => x.category) ? 'Outros' : '');
            if (category !== group && category) lines.push(`${lines.length ? '\n' : ''}*${category}*`);
            group = category;
            const sizes = variations.filter((v) => v.product_id === p.id).map((v) => `${v.name}: ${money(p.price + v.price_modifier)}`);
            lines.push(sizes.length ? `• ${p.name} (${sizes.join(' | ')})` : `• ${p.name}: ${money(p.price)}`);
            if (p.description) lines.push(`  _${p.description}_`);
        }
        return lines.join('\n');
    }
}

module.exports = new CatalogService();
