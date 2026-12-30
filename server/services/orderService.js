const db = require('../db/database');
const crypto = require('crypto');
const { publish } = require('./events');

const genId = () => crypto.randomUUID();
const money = (value) => `R$ ${Number(value).toFixed(2).replace('.', ',')}`;

class OrderService {
    // ─── CART / ACTIVE ORDER ───

    async getActiveOrder(sessionId, chatId) {
        const order = await db.get(
            `SELECT * FROM catalog_orders WHERE session_id = ? AND chat_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 1`,
            [sessionId, chatId]
        );
        if (order) {
            order.items = await db.all('SELECT * FROM catalog_order_items WHERE order_id = ?', [order.id]);
        }
        return order;
    }

    async getOrCreateActiveOrder(sessionId, chatId, leadName = '') {
        let order = await this.getActiveOrder(sessionId, chatId);
        if (!order) {
            order = await this.createOrder(sessionId, chatId, leadName);
        }
        return order;
    }

    async createOrder(sessionId, chatId, leadName = '') {
        const id = genId();
        const now = Date.now();
        await db.run(
            `INSERT INTO catalog_orders (id, session_id, chat_id, lead_name, status, subtotal, delivery_fee, total, payment_status, created_at, updated_at)
             VALUES (?, ?, ?, ?, 'pending', 0, 0, 0, 'pending', ?, ?)`,
            [id, sessionId, chatId, leadName, now, now]
        );
        return { id, session_id: sessionId, chat_id: chatId, lead_name: leadName, status: 'pending', subtotal: 0, delivery_fee: 0, total: 0, payment_status: 'pending', items: [], created_at: now, updated_at: now };
    }

    // ─── ITEMS ───

    async addItem(orderId, { product_id, product_name, variation_name, quantity = 1, unit_price }) {
        await db.run(
            `INSERT INTO catalog_order_items (order_id, product_id, product_name, variation_name, quantity, unit_price)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [orderId, product_id || null, product_name, variation_name || null, quantity, unit_price]
        );
        await this.recalculate(orderId);
        return this.getOrder(orderId);
    }

    async removeItem(orderId, itemId) {
        await db.run('DELETE FROM catalog_order_items WHERE id = ? AND order_id = ?', [itemId, orderId]);
        await this.recalculate(orderId);
    }

    async removeItemByName(orderId, productName) {
        await db.run('DELETE FROM catalog_order_items WHERE order_id = ? AND product_name LIKE ?', [orderId, `%${productName}%`]);
        await this.recalculate(orderId);
    }

    async clearItems(orderId) {
        await db.run('DELETE FROM catalog_order_items WHERE order_id = ?', [orderId]);
        await this.recalculate(orderId);
    }

    async recalculate(orderId) {
        const items = await db.all('SELECT * FROM catalog_order_items WHERE order_id = ?', [orderId]);
        const subtotal = items.reduce((sum, item) => sum + (item.unit_price * item.quantity), 0);
        const order = await db.get('SELECT delivery_fee FROM catalog_orders WHERE id = ?', [orderId]);
        const total = subtotal + (order?.delivery_fee || 0);
        await db.run(
            'UPDATE catalog_orders SET subtotal = ?, total = ?, updated_at = ? WHERE id = ?',
            [subtotal, total, Date.now(), orderId]
        );
    }

    // ─── ORDER MANAGEMENT ───

    async getOrder(orderId) {
        const order = await db.get('SELECT * FROM catalog_orders WHERE id = ?', [orderId]);
        if (order) {
            order.items = await db.all('SELECT * FROM catalog_order_items WHERE order_id = ?', [orderId]);
        }
        return order;
    }

    async confirmOrder(orderId, { delivery_address, payment_method, delivery_fee = 0, notes }) {
        const now = Date.now();
        await db.run(
            `UPDATE catalog_orders SET status = 'confirmed', delivery_address = ?, payment_method = ?, delivery_fee = ?, notes = ?, updated_at = ? WHERE id = ?`,
            [delivery_address || null, payment_method || null, delivery_fee, notes || null, now, orderId]
        );
        await this.recalculate(orderId);
        const order = await this.getOrder(orderId);
        if (order) publish('order_confirmed', order.session_id, order.chat_id, { orderId, total: order.total });
        return order;
    }

    async updateStatus(orderId, status) {
        const validStatuses = ['pending', 'confirmed', 'preparing', 'delivering', 'delivered', 'cancelled'];
        if (!validStatuses.includes(status)) throw new Error(`Status inválido: ${status}`);

        await db.run('UPDATE catalog_orders SET status = ?, updated_at = ? WHERE id = ?', [status, Date.now(), orderId]);
        return this.getOrder(orderId);
    }

    async updatePaymentStatus(orderId, paymentStatus) {
        await db.run('UPDATE catalog_orders SET payment_status = ?, updated_at = ? WHERE id = ?', [paymentStatus, Date.now(), orderId]);
    }

    // ─── LISTINGS ───

    async getOrders(sessionId, { status, chatId, limit = 50, offset = 0 } = {}) {
        let sql = 'SELECT * FROM catalog_orders WHERE session_id = ?';
        const params = [sessionId];

        if (status) {
            sql += ' AND status = ?';
            params.push(status);
        }

        if (chatId) {
            sql += ' AND chat_id = ?';
            params.push(chatId);
        }

        sql += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
        params.push(limit, offset);

        const orders = await db.all(sql, params);
        for (const order of orders) {
            order.items = await db.all('SELECT * FROM catalog_order_items WHERE order_id = ?', [order.id]);
        }
        return orders;
    }

    // ─── FORMAT FOR BOT ───

    formatOrderSummary(order) {
        if (!order || !order.items || order.items.length === 0) return 'Carrinho vazio.';

        let text = '*Seu pedido:*\n';
        for (const item of order.items) {
            const variation = item.variation_name ? ` (${item.variation_name})` : '';
            text += `• ${item.quantity}x ${item.product_name}${variation}: ${money(item.unit_price * item.quantity)}\n`;
        }
        if (order.delivery_fee > 0) {
            text += `Taxa de entrega: ${money(order.delivery_fee)}\n`;
        }
        text += `*Total: ${money(order.total)}*`;
        return text;
    }
}

module.exports = new OrderService();
