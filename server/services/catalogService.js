const db = require('../db/database');
const crypto = require('crypto');

const genId = () => crypto.randomUUID();

class CatalogService {
    // ─── CATEGORIES ───

    async getCategories(sessionId) {
        return db.all(
            'SELECT * FROM catalog_categories WHERE session_id = ? ORDER BY display_order, name',
            [sessionId]
        );
    }

    async addCategory(sessionId, { name, icon = 'category' }) {
        const id = genId();
        const maxOrder = await db.get(
            'SELECT MAX(display_order) as max_order FROM catalog_categories WHERE session_id = ?',
            [sessionId]
        );
        const order = (maxOrder?.max_order ?? -1) + 1;

        await db.run(
            'INSERT INTO catalog_categories (id, session_id, name, icon, display_order) VALUES (?, ?, ?, ?, ?)',
            [id, sessionId, name, icon, order]
        );
        return { id, session_id: sessionId, name, icon, display_order: order, is_active: 1 };
    }

    async updateCategory(categoryId, data) {
        const fields = [];
        const values = [];
        if (data.name !== undefined) { fields.push('name = ?'); values.push(data.name); }
        if (data.icon !== undefined) { fields.push('icon = ?'); values.push(data.icon); }
        if (data.display_order !== undefined) { fields.push('display_order = ?'); values.push(data.display_order); }
        if (data.is_active !== undefined) { fields.push('is_active = ?'); values.push(data.is_active ? 1 : 0); }

        if (fields.length === 0) return;
        values.push(categoryId);
        await db.run(`UPDATE catalog_categories SET ${fields.join(', ')} WHERE id = ?`, values);
    }

    async deleteCategory(categoryId) {
        await db.run('UPDATE catalog_products SET category_id = NULL WHERE category_id = ?', [categoryId]);
        await db.run('DELETE FROM catalog_categories WHERE id = ?', [categoryId]);
    }

    // ─── PRODUCTS ───

    async getProducts(sessionId, categoryId = null) {
        let sql = 'SELECT p.*, c.name as category_name FROM catalog_products p LEFT JOIN catalog_categories c ON p.category_id = c.id WHERE p.session_id = ?';
        const params = [sessionId];

        if (categoryId) {
            sql += ' AND p.category_id = ?';
            params.push(categoryId);
        }

        sql += ' ORDER BY p.display_order, p.name';
        return db.all(sql, params);
    }

    getAvailableProducts(sessionId) {
        return db.all(
            'SELECT * FROM catalog_products WHERE session_id = ? AND is_available = 1 ORDER BY display_order, name LIMIT 200',
            [sessionId]
        );
    }

    async getProduct(productId) {
        const product = await db.get('SELECT * FROM catalog_products WHERE id = ?', [productId]);
        if (product) {
            product.variations = await db.all(
                'SELECT * FROM catalog_variations WHERE product_id = ? ORDER BY name',
                [productId]
            );
        }
        return product;
    }

    async addProduct(sessionId, { name, description, price, category_id, image_url }) {
        const id = genId();
        const now = Date.now();
        const maxOrder = await db.get(
            'SELECT MAX(display_order) as max_order FROM catalog_products WHERE session_id = ?',
            [sessionId]
        );
        const order = (maxOrder?.max_order ?? -1) + 1;

        await db.run(
            `INSERT INTO catalog_products (id, session_id, category_id, name, description, price, image_url, display_order, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [id, sessionId, category_id || null, name, description || '', price, image_url || null, order, now]
        );
        return { id, session_id: sessionId, category_id, name, description, price, image_url, is_available: 1, display_order: order, created_at: now };
    }

    async updateProduct(productId, data) {
        const fields = [];
        const values = [];
        const allowed = ['name', 'description', 'price', 'category_id', 'image_url', 'display_order'];
        for (const key of allowed) {
            if (data[key] !== undefined) { fields.push(`${key} = ?`); values.push(data[key]); }
        }
        if (data.is_available !== undefined) { fields.push('is_available = ?'); values.push(data.is_available ? 1 : 0); }

        if (fields.length === 0) return;
        values.push(productId);
        await db.run(`UPDATE catalog_products SET ${fields.join(', ')} WHERE id = ?`, values);
    }

    async toggleAvailability(productId) {
        await db.run('UPDATE catalog_products SET is_available = CASE WHEN is_available = 1 THEN 0 ELSE 1 END WHERE id = ?', [productId]);
        return db.get('SELECT * FROM catalog_products WHERE id = ?', [productId]);
    }

    async deleteProduct(productId) {
        await db.run('DELETE FROM catalog_variations WHERE product_id = ?', [productId]);
        await db.run('DELETE FROM catalog_products WHERE id = ?', [productId]);
    }

    // ─── VARIATIONS ───

    async getVariations(productId) {
        return db.all('SELECT * FROM catalog_variations WHERE product_id = ? ORDER BY name', [productId]);
    }

    async addVariation(productId, { name, price_modifier = 0 }) {
        const id = genId();
        await db.run(
            'INSERT INTO catalog_variations (id, product_id, name, price_modifier) VALUES (?, ?, ?, ?)',
            [id, productId, name, price_modifier]
        );
        return { id, product_id: productId, name, price_modifier, is_available: 1 };
    }

    async updateVariation(variationId, data) {
        const fields = [];
        const values = [];
        if (data.name !== undefined) { fields.push('name = ?'); values.push(data.name); }
        if (data.price_modifier !== undefined) { fields.push('price_modifier = ?'); values.push(data.price_modifier); }
        if (data.is_available !== undefined) { fields.push('is_available = ?'); values.push(data.is_available ? 1 : 0); }

        if (fields.length === 0) return;
        values.push(variationId);
        await db.run(`UPDATE catalog_variations SET ${fields.join(', ')} WHERE id = ?`, values);
    }

    async deleteVariation(variationId) {
        await db.run('DELETE FROM catalog_variations WHERE id = ?', [variationId]);
    }

    // ─── FORMATTED CATALOG (for bot) ───

    async getFormattedCatalog(sessionId) {
        const categories = await db.all(
            'SELECT * FROM catalog_categories WHERE session_id = ? AND is_active = 1 ORDER BY display_order',
            [sessionId]
        );

        const products = await db.all(
            `SELECT p.*, c.name as category_name
             FROM catalog_products p
             LEFT JOIN catalog_categories c ON p.category_id = c.id
             WHERE p.session_id = ? AND p.is_available = 1
             ORDER BY c.display_order, p.display_order`,
            [sessionId]
        );

        if (products.length === 0) return null;

        // Load variations for all products
        const productIds = products.map(p => p.id);
        let variations = [];
        if (productIds.length > 0) {
            const placeholders = productIds.map(() => '?').join(',');
            variations = await db.all(
                `SELECT * FROM catalog_variations WHERE product_id IN (${placeholders}) AND is_available = 1 ORDER BY name`,
                productIds
            );
        }

        const varMap = {};
        for (const v of variations) {
            if (!varMap[v.product_id]) varMap[v.product_id] = [];
            varMap[v.product_id].push(v);
        }

        // Group products by category
        const grouped = {};
        for (const p of products) {
            const cat = p.category_name || 'Outros';
            if (!grouped[cat]) grouped[cat] = [];
            grouped[cat].push(p);
        }

        let text = '';
        for (const [catName, catProducts] of Object.entries(grouped)) {
            text += `\n📦 *${catName.toUpperCase()}*\n`;
            for (const p of catProducts) {
                const vars = varMap[p.id];
                if (vars && vars.length > 0) {
                    const varText = vars.map(v => {
                        const finalPrice = p.price + v.price_modifier;
                        return `${v.name}: R$${finalPrice.toFixed(2)}`;
                    }).join(' | ');
                    text += `• ${p.name} (${varText})\n`;
                } else {
                    text += `• ${p.name} — R$${p.price.toFixed(2)}\n`;
                }
                if (p.description) text += `  _${p.description}_\n`;
            }
        }

        return text.trim();
    }
}

module.exports = new CatalogService();
