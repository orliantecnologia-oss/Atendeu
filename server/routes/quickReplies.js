const express = require('express');
const multer = require('multer');
const os = require('os');
const db = require('../db/database');
const quickReplyService = require('../services/quickReplyService');
const quickReplyMediaService = require('../services/quickReplyMediaService');
const quickReplySuggestionService = require('../services/quickReplySuggestionService');

module.exports = (sessionManager) => {
    const router = express.Router();

    /** Confere se a resposta rápida (ou a mídia dela) é da empresa do usuário. */
    const ownsReply = async (req, res, next) => {
        const row = await db.get('SELECT 1 FROM quick_replies WHERE id = ? AND company_id = ?', [
            req.params.id,
            req.user.companyId
        ]);
        if (!row) return res.status(404).json({ error: 'Resposta rápida não encontrada' });
        next();
    };
    const ownsMedia = async (req, res, next) => {
        req.media = await db.get(
            'SELECT m.* FROM quick_reply_media m JOIN quick_replies r ON r.id = m.reply_id WHERE m.id = ? AND r.company_id = ?',
            [req.params.mediaId, req.user.companyId]
        );
        if (!req.media) return res.status(404).json({ error: 'Mídia não encontrada' });
        next();
    };
    // Categorias padrão (sem empresa) são compartilhadas e só o administrador pode alterá-las.
    const ownsCategory = async (req, res, next) => {
        const row = await db.get('SELECT company_id FROM quick_reply_categories WHERE id = ?', [req.params.id]);
        if (!row || (row.company_id ? row.company_id !== req.user.companyId : !req.user.isMaster)) {
            return res.status(403).json({ error: 'Esta categoria não pode ser alterada.' });
        }
        next();
    };
    const validSession = (req, res, next) => {
        const id = req.body?.session_id || req.body?.sessionId || req.query.sessionId;
        if (id && !sessionManager.canAccess(req.user, id))
            return res.status(404).json({ error: 'Sessão não encontrada.' });
        next();
    };

    // Configure multer for file uploads
    const upload = multer({
        dest: os.tmpdir(),
        limits: {
            fileSize: 20 * 1024 * 1024 // 20MB max
        }
    });

    // ===== CATEGORIES =====

    /**
     * GET /api/quick-replies/categories
     * List all categories
     */
    router.get('/categories', async (req, res) => {
        try {
            const categories = await quickReplyService.getAllCategories(req.user.companyId);
            res.json(categories);
        } catch (error) {
            console.error('[QuickReplies API] Error getting categories:', error);
            res.status(500).json({ error: 'Failed to get categories' });
        }
    });

    /**
     * POST /api/quick-replies/categories
     * Create a new category
     */
    router.post('/categories', async (req, res) => {
        try {
            const { name, icon, color, display_order } = req.body;

            if (!name) {
                return res.status(400).json({ error: 'Category name is required' });
            }

            const category = await quickReplyService.createCategory(req.user.companyId, {
                name,
                icon: icon || 'folder',
                color: color || '#6B7280',
                display_order: display_order || 0
            });

            res.status(201).json(category);
        } catch (error) {
            console.error('[QuickReplies API] Error creating category:', error);
            res.status(500).json({ error: 'Failed to create category' });
        }
    });

    /**
     * PUT /api/quick-replies/categories/:id
     * Update a category
     */
    router.put('/categories/:id', ownsCategory, async (req, res) => {
        try {
            const { id } = req.params;
            const { name, icon, color, display_order } = req.body;

            const category = await quickReplyService.updateCategory(id, {
                name,
                icon,
                color,
                display_order
            });

            res.json(category);
        } catch (error) {
            console.error('[QuickReplies API] Error updating category:', error);
            res.status(500).json({ error: 'Failed to update category' });
        }
    });

    /**
     * DELETE /api/quick-replies/categories/:id
     * Delete a category
     */
    router.delete('/categories/:id', ownsCategory, async (req, res) => {
        try {
            const { id } = req.params;
            await quickReplyService.deleteCategory(id);
            res.json({ success: true });
        } catch (error) {
            console.error('[QuickReplies API] Error deleting category:', error);
            res.status(500).json({ error: 'Failed to delete category' });
        }
    });

    // ===== QUICK REPLIES =====

    /**
     * GET /api/quick-replies
     * List all quick replies
     * Query params: sessionId (optional), search (optional)
     */
    router.get('/', validSession, async (req, res) => {
        try {
            const { sessionId, search } = req.query;

            let replies;
            if (search) {
                replies = await quickReplyService.searchQuickReplies(req.user.companyId, search, sessionId);
            } else {
                replies = await quickReplyService.getAllQuickReplies(req.user.companyId, sessionId);
            }

            res.json(replies);
        } catch (error) {
            console.error('[QuickReplies API] Error getting quick replies:', error);
            res.status(500).json({ error: 'Failed to get quick replies' });
        }
    });

    /**
     * GET /api/quick-replies/:id
     * Get a single quick reply with media
     */
    router.get('/:id', ownsReply, async (req, res) => {
        try {
            const { id } = req.params;
            const reply = await quickReplyService.getQuickReplyById(id);

            if (!reply) {
                return res.status(404).json({ error: 'Quick reply not found' });
            }

            res.json(reply);
        } catch (error) {
            console.error('[QuickReplies API] Error getting quick reply:', error);
            res.status(500).json({ error: 'Failed to get quick reply' });
        }
    });

    /**
     * POST /api/quick-replies
     * Create a new quick reply
     */
    router.post('/', validSession, async (req, res) => {
        try {
            const { category_id, title, content, variables, session_id } = req.body;

            if (!category_id || !title || !content) {
                return res.status(400).json({ error: 'Category, title, and content are required' });
            }

            const reply = await quickReplyService.createQuickReply(req.user.companyId, {
                category_id: parseInt(category_id),
                title,
                content,
                variables: variables || [],
                session_id: session_id || null
            });

            res.status(201).json(reply);
        } catch (error) {
            console.error('[QuickReplies API] Error creating quick reply:', error);
            res.status(500).json({ error: 'Failed to create quick reply' });
        }
    });

    /**
     * PUT /api/quick-replies/:id
     * Update a quick reply
     */
    router.put('/:id', ownsReply, async (req, res) => {
        try {
            const { id } = req.params;
            const { category_id, title, content, variables } = req.body;

            const reply = await quickReplyService.updateQuickReply(id, {
                category_id: parseInt(category_id),
                title,
                content,
                variables: variables || []
            });

            res.json(reply);
        } catch (error) {
            console.error('[QuickReplies API] Error updating quick reply:', error);
            res.status(500).json({ error: 'Failed to update quick reply' });
        }
    });

    /**
     * DELETE /api/quick-replies/:id
     * Delete a quick reply
     */
    router.delete('/:id', ownsReply, async (req, res) => {
        try {
            const { id } = req.params;
            await quickReplyService.deleteQuickReply(id);
            res.json({ success: true });
        } catch (error) {
            console.error('[QuickReplies API] Error deleting quick reply:', error);
            res.status(500).json({ error: 'Failed to delete quick reply' });
        }
    });

    /**
     * POST /api/quick-replies/:id/use
     * Increment usage count
     */
    router.post('/:id/use', ownsReply, async (req, res) => {
        try {
            const { id } = req.params;
            await quickReplyService.incrementUsageCount(id);
            res.json({ success: true });
        } catch (error) {
            console.error('[QuickReplies API] Error incrementing usage:', error);
            res.status(500).json({ error: 'Failed to increment usage' });
        }
    });

    // ===== MEDIA =====

    /**
     * POST /api/quick-replies/:id/media
     * Upload media for a quick reply
     */
    router.post('/:id/media', ownsReply, upload.single('file'), async (req, res) => {
        try {
            const { id } = req.params;
            const file = req.file;

            if (!file) {
                return res.status(400).json({ error: 'No file provided' });
            }

            const media = await quickReplyMediaService.uploadMedia(file, id);
            res.status(201).json(media);
        } catch (error) {
            console.error('[QuickReplies API] Error uploading media:', error);
            res.status(500).json({ error: error.message || 'Failed to upload media' });
        }
    });

    /**
     * GET /api/quick-replies/:id/media
     * Get all media for a quick reply
     */
    router.get('/:id/media', ownsReply, async (req, res) => {
        try {
            const { id } = req.params;
            const media = await quickReplyMediaService.getMediaByReplyId(id);
            res.json(media);
        } catch (error) {
            console.error('[QuickReplies API] Error getting media:', error);
            res.status(500).json({ error: 'Failed to get media' });
        }
    });

    /**
     * DELETE /api/quick-replies/media/:mediaId
     * Delete a media file
     */
    router.delete('/media/:mediaId', ownsMedia, async (req, res) => {
        try {
            const { mediaId } = req.params;
            await quickReplyMediaService.deleteMedia(mediaId);
            res.json({ success: true });
        } catch (error) {
            console.error('[QuickReplies API] Error deleting media:', error);
            res.status(500).json({ error: 'Failed to delete media' });
        }
    });

    /** GET /api/quick-replies/media/:mediaId/file */
    router.get('/media/:mediaId/file', ownsMedia, (req, res) => {
        res.type(req.media.mime_type || 'application/octet-stream');
        res.sendFile(quickReplyMediaService.getFilePath(req.media.file_path));
    });

    // ===== AI SUGGESTIONS =====

    /**
     * POST /api/quick-replies/suggest
     * Get AI-powered suggestions based on conversation context
     * Body: { chatId, sessionId }
     */
    router.post('/suggest', validSession, async (req, res) => {
        try {
            const { chatId, sessionId } = req.body;

            if (!chatId || !sessionId) {
                return res.status(400).json({ error: 'chatId e sessionId são obrigatórios' });
            }

            const suggestions = await quickReplySuggestionService.getSuggestions(
                req.user.companyId,
                sessionManager.getSession(sessionId).config,
                chatId
            );
            res.json(suggestions);
        } catch (error) {
            console.error('[QuickReplies API] Error getting suggestions:', error);
            res.status(500).json({ error: 'Failed to get suggestions' });
        }
    });

    return router;
};
