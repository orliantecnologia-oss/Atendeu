const db = require('../db/database');

class QuickReplyService {
    /**
     * Get all categories
     */
    async getAllCategories(companyId) {
        try {
            const categories = await db.all(
                'SELECT * FROM quick_reply_categories WHERE company_id IS NULL OR company_id = ? ORDER BY display_order ASC, name ASC',
                [companyId]
            );
            return categories;
        } catch (error) {
            console.error('[QuickReplyService] Error getting categories:', error);
            throw error;
        }
    }

    /**
     * Create a new category
     */
    async createCategory(companyId, data) {
        try {
            const { name, icon = 'folder', color = '#6B7280', display_order = 0 } = data;
            const result = await db.run(
                'INSERT INTO quick_reply_categories (company_id, name, icon, color, display_order) VALUES (?, ?, ?, ?, ?)',
                [companyId, name, icon, color, display_order]
            );
            return { id: result.id, name, icon, color, display_order };
        } catch (error) {
            console.error('[QuickReplyService] Error creating category:', error);
            throw error;
        }
    }

    /**
     * Update a category
     */
    async updateCategory(id, data) {
        try {
            const { name, icon, color, display_order } = data;
            await db.run(
                'UPDATE quick_reply_categories SET name = ?, icon = ?, color = ?, display_order = ? WHERE id = ?',
                [name, icon, color, display_order, id]
            );
            return { id, ...data };
        } catch (error) {
            console.error('[QuickReplyService] Error updating category:', error);
            throw error;
        }
    }

    /**
     * Delete a category (cascade deletes replies)
     */
    async deleteCategory(id) {
        try {
            await db.run('DELETE FROM quick_reply_categories WHERE id = ?', [id]);
            return { success: true };
        } catch (error) {
            console.error('[QuickReplyService] Error deleting category:', error);
            throw error;
        }
    }

    /**
     * Get all quick replies (optionally filtered by session)
     */
    async getAllQuickReplies(companyId, sessionId = null) {
        try {
            let sql = `
                SELECT 
                    qr.*,
                    qrc.name as category_name,
                    qrc.icon as category_icon,
                    qrc.color as category_color,
                    (SELECT COUNT(*) FROM quick_reply_media WHERE reply_id = qr.id) as media_count
                FROM quick_replies qr
                LEFT JOIN quick_reply_categories qrc ON qr.category_id = qrc.id
            `;

            const params = [companyId];
            sql += ' WHERE qr.company_id = ?';
            if (sessionId) {
                sql += ' AND (qr.session_id = ? OR qr.session_id IS NULL)';
                params.push(sessionId);
            }

            sql += ' ORDER BY qr.usage_count DESC, qr.updated_at DESC';

            const replies = await db.all(sql, params);

            // Fetch media and parse variables for each reply
            const enrichedReplies = await Promise.all(replies.map(async (reply) => {
                const media = await db.all('SELECT * FROM quick_reply_media WHERE reply_id = ?', [reply.id]);
                return {
                    ...reply,
                    variables: JSON.parse(reply.variables || '[]'),
                    media: media || []
                };
            }));

            return enrichedReplies;
        } catch (error) {
            console.error('[QuickReplyService] Error getting quick replies:', error);
            throw error;
        }
    }

    /**
     * Get a single quick reply by ID with media
     */
    async getQuickReplyById(id) {
        try {
            const reply = await db.get(
                `SELECT 
                    qr.*,
                    qrc.name as category_name,
                    qrc.icon as category_icon,
                    qrc.color as category_color
                FROM quick_replies qr
                LEFT JOIN quick_reply_categories qrc ON qr.category_id = qrc.id
                WHERE qr.id = ?`,
                [id]
            );

            if (!reply) return null;

            // Get media
            const media = await db.all('SELECT * FROM quick_reply_media WHERE reply_id = ?', [id]);

            return {
                ...reply,
                variables: JSON.parse(reply.variables || '[]'),
                media
            };
        } catch (error) {
            console.error('[QuickReplyService] Error getting quick reply:', error);
            throw error;
        }
    }

    /**
     * Create a new quick reply
     */
    async createQuickReply(companyId, data) {
        try {
            const {
                category_id,
                title,
                content,
                variables = [],
                session_id = null
            } = data;

            const result = await db.run(
                `INSERT INTO quick_replies 
                (company_id, category_id, title, content, variables, session_id, created_at, updated_at) 
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    companyId,
                    category_id,
                    title,
                    content,
                    JSON.stringify(variables),
                    session_id,
                    Date.now(),
                    Date.now()
                ]
            );

            return { id: result.id, ...data, variables };
        } catch (error) {
            console.error('[QuickReplyService] Error creating quick reply:', error);
            throw error;
        }
    }

    /**
     * Update a quick reply
     */
    async updateQuickReply(id, data) {
        try {
            const { category_id, title, content, variables } = data;

            await db.run(
                `UPDATE quick_replies 
                SET category_id = ?, title = ?, content = ?, variables = ?, updated_at = ? 
                WHERE id = ?`,
                [category_id, title, content, JSON.stringify(variables || []), Date.now(), id]
            );

            return { id, ...data };
        } catch (error) {
            console.error('[QuickReplyService] Error updating quick reply:', error);
            throw error;
        }
    }

    /**
     * Delete a quick reply (cascade deletes media)
     */
    async deleteQuickReply(id) {
        try {
            await db.run('DELETE FROM quick_replies WHERE id = ?', [id]);
            return { success: true };
        } catch (error) {
            console.error('[QuickReplyService] Error deleting quick reply:', error);
            throw error;
        }
    }

    /**
     * Increment usage count
     */
    async incrementUsageCount(id) {
        try {
            await db.run('UPDATE quick_replies SET usage_count = usage_count + 1 WHERE id = ?', [id]);
            return { success: true };
        } catch (error) {
            console.error('[QuickReplyService] Error incrementing usage:', error);
            throw error;
        }
    }

    /**
     * Parse variables in content
     * Example: "Olá {nome}, são {hora}!" with context { nome: "João", hora: "15:30" }
     * Returns: "Olá João, são 15:30!"
     */
    parseVariables(content, context) {
        let parsed = content;

        // Replace all {variable} placeholders
        Object.keys(context).forEach(key => {
            const regex = new RegExp(`\\{${key}\\}`, 'g');
            parsed = parsed.replace(regex, context[key] || '');
        });

        // Add default variables
        const now = new Date();
        const defaults = {
            hora: now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
            data: now.toLocaleDateString('pt-BR'),
            dia_semana: now.toLocaleDateString('pt-BR', { weekday: 'long' })
        };

        Object.keys(defaults).forEach(key => {
            const regex = new RegExp(`\\{${key}\\}`, 'g');
            parsed = parsed.replace(regex, defaults[key]);
        });

        return parsed;
    }

    /**
     * Search quick replies by query
     */
    async searchQuickReplies(companyId, query, sessionId = null) {
        try {
            let sql = `
                SELECT 
                    qr.*,
                    qrc.name as category_name,
                    qrc.icon as category_icon,
                    qrc.color as category_color
                FROM quick_replies qr
                LEFT JOIN quick_reply_categories qrc ON qr.category_id = qrc.id
                WHERE qr.company_id = ? AND (qr.title LIKE ? OR qr.content LIKE ?)
            `;

            const params = [companyId, `%${query}%`, `%${query}%`];

            if (sessionId) {
                sql += ' AND (qr.session_id = ? OR qr.session_id IS NULL)';
                params.push(sessionId);
            }

            sql += ' ORDER BY qr.usage_count DESC LIMIT 20';

            const replies = await db.all(sql, params);

            // Fetch media and parse variables for each reply
            const enrichedReplies = await Promise.all(replies.map(async (reply) => {
                const media = await db.all('SELECT * FROM quick_reply_media WHERE reply_id = ?', [reply.id]);
                return {
                    ...reply,
                    variables: JSON.parse(reply.variables || '[]'),
                    media: media || []
                };
            }));

            return enrichedReplies;
        } catch (error) {
            console.error('[QuickReplyService] Error searching quick replies:', error);
            throw error;
        }
    }
}

module.exports = new QuickReplyService();
