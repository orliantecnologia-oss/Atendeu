const express = require('express');
const catalogService = require('../services/catalogService');
const orderService = require('../services/orderService');
const ownership = require('../middleware/ownership');
const db = require('../db/database');

module.exports = (sessionManager, io) => {
    const router = express.Router({ mergeParams: true });
    const owns = (table, param) => ownership(sessionManager, table, param);
    const ownsVariation = async (req, res, next) => {
        const row = await db.get(
            'SELECT 1 FROM catalog_variations v JOIN catalog_products p ON p.id = v.product_id WHERE v.id = ? AND p.session_id = ?',
            [req.params.id, req.sessionId]
        );
        if (!row) return res.status(404).json({ error: 'Variação não encontrada.' });
        next();
    };

    // ─── CATEGORIES ───

    router.get('/categories', async (req, res) => {
        try {
            const categories = await catalogService.getCategories(req.sessionId);
            res.json(categories);
        } catch (err) {
            console.error('[Catalog API] Error getting categories:', err);
            res.status(500).json({ error: err.message });
        }
    });

    router.post('/categories', async (req, res) => {
        try {
            const category = await catalogService.addCategory(req.sessionId, req.body);
            res.status(201).json(category);
        } catch (err) {
            console.error('[Catalog API] Error adding category:', err);
            res.status(500).json({ error: err.message });
        }
    });

    router.put('/categories/:id', owns('catalog_categories'), async (req, res) => {
        try {
            await catalogService.updateCategory(req.params.id, req.body);
            res.json({ success: true });
        } catch (err) {
            console.error('[Catalog API] Error updating category:', err);
            res.status(500).json({ error: err.message });
        }
    });

    router.delete('/categories/:id', owns('catalog_categories'), async (req, res) => {
        try {
            await catalogService.deleteCategory(req.params.id);
            res.json({ success: true });
        } catch (err) {
            console.error('[Catalog API] Error deleting category:', err);
            res.status(500).json({ error: err.message });
        }
    });

    // ─── PRODUCTS ───

    router.get('/products', async (req, res) => {
        try {
            const products = await catalogService.getProducts(req.sessionId, req.query.category_id);
            res.json(products);
        } catch (err) {
            console.error('[Catalog API] Error getting products:', err);
            res.status(500).json({ error: err.message });
        }
    });

    router.get('/products/:id', owns('catalog_products'), async (req, res) => {
        try {
            const product = await catalogService.getProduct(req.params.id);
            if (!product) return res.status(404).json({ error: 'Produto não encontrado' });
            res.json(product);
        } catch (err) {
            console.error('[Catalog API] Error getting product:', err);
            res.status(500).json({ error: err.message });
        }
    });

    router.post('/products', async (req, res) => {
        try {
            const product = await catalogService.addProduct(req.sessionId, req.body);
            res.status(201).json(product);
        } catch (err) {
            console.error('[Catalog API] Error adding product:', err);
            res.status(500).json({ error: err.message });
        }
    });

    router.put('/products/:id', owns('catalog_products'), async (req, res) => {
        try {
            await catalogService.updateProduct(req.params.id, req.body);
            res.json({ success: true });
        } catch (err) {
            console.error('[Catalog API] Error updating product:', err);
            res.status(500).json({ error: err.message });
        }
    });

    router.post('/products/:id/toggle', owns('catalog_products'), async (req, res) => {
        try {
            const product = await catalogService.toggleAvailability(req.params.id);
            res.json(product);
        } catch (err) {
            console.error('[Catalog API] Error toggling product:', err);
            res.status(500).json({ error: err.message });
        }
    });

    router.delete('/products/:id', owns('catalog_products'), async (req, res) => {
        try {
            await catalogService.deleteProduct(req.params.id);
            res.json({ success: true });
        } catch (err) {
            console.error('[Catalog API] Error deleting product:', err);
            res.status(500).json({ error: err.message });
        }
    });

    // ─── VARIATIONS ───

    router.get('/products/:productId/variations', owns('catalog_products', 'productId'), async (req, res) => {
        try {
            const variations = await catalogService.getVariations(req.params.productId);
            res.json(variations);
        } catch (err) {
            console.error('[Catalog API] Error getting variations:', err);
            res.status(500).json({ error: err.message });
        }
    });

    router.post('/products/:productId/variations', owns('catalog_products', 'productId'), async (req, res) => {
        try {
            const variation = await catalogService.addVariation(req.params.productId, req.body);
            res.status(201).json(variation);
        } catch (err) {
            console.error('[Catalog API] Error adding variation:', err);
            res.status(500).json({ error: err.message });
        }
    });

    router.put('/variations/:id', ownsVariation, async (req, res) => {
        try {
            await catalogService.updateVariation(req.params.id, req.body);
            res.json({ success: true });
        } catch (err) {
            console.error('[Catalog API] Error updating variation:', err);
            res.status(500).json({ error: err.message });
        }
    });

    router.delete('/variations/:id', ownsVariation, async (req, res) => {
        try {
            await catalogService.deleteVariation(req.params.id);
            res.json({ success: true });
        } catch (err) {
            console.error('[Catalog API] Error deleting variation:', err);
            res.status(500).json({ error: err.message });
        }
    });

    // ─── ORDERS ───

    router.get('/orders', async (req, res) => {
        try {
            const { status, limit, offset } = req.query;
            const orders = await orderService.getOrders(req.sessionId, {
                status,
                limit: limit ? parseInt(limit) : 50,
                offset: offset ? parseInt(offset) : 0
            });
            res.json(orders);
        } catch (err) {
            console.error('[Catalog API] Error getting orders:', err);
            res.status(500).json({ error: err.message });
        }
    });

    router.get('/orders/stats', async (req, res) => {
        try {
            const stats = await orderService.getOrderStats(req.sessionId);
            res.json(stats);
        } catch (err) {
            console.error('[Catalog API] Error getting order stats:', err);
            res.status(500).json({ error: err.message });
        }
    });

    router.get('/orders/:id', owns('catalog_orders'), async (req, res) => {
        try {
            const order = await orderService.getOrder(req.params.id);
            if (!order) return res.status(404).json({ error: 'Pedido não encontrado' });
            res.json(order);
        } catch (err) {
            console.error('[Catalog API] Error getting order:', err);
            res.status(500).json({ error: err.message });
        }
    });

    router.put('/orders/:id/status', owns('catalog_orders'), async (req, res) => {
        try {
            const order = await orderService.updateStatus(req.params.id, req.body.status);
            // Emit real-time update
            io.emit('orderUpdated', { sessionId: req.sessionId, order });
            res.json(order);
        } catch (err) {
            console.error('[Catalog API] Error updating order status:', err);
            res.status(500).json({ error: err.message });
        }
    });

    router.put('/orders/:id/payment', owns('catalog_orders'), async (req, res) => {
        try {
            await orderService.updatePaymentStatus(req.params.id, req.body.payment_status);
            res.json({ success: true });
        } catch (err) {
            console.error('[Catalog API] Error updating payment status:', err);
            res.status(500).json({ error: err.message });
        }
    });

    return router;
};
