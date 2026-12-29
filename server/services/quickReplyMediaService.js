const db = require('../db/database');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const UPLOAD_DIR = process.env.USER_DATA_PATH
    ? path.join(process.env.USER_DATA_PATH, 'quick_reply_media')
    : path.join(__dirname, '../storage/quick_reply_media');

// Ensure upload directory exists
if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    console.log('[QuickReplyMediaService] Created upload directory:', UPLOAD_DIR);
}

class QuickReplyMediaService {
    constructor() {
        this.uploadDir = UPLOAD_DIR;

        // File size limits (in bytes)
        this.limits = {
            image: 5 * 1024 * 1024,    // 5MB
            video: 20 * 1024 * 1024,   // 20MB
            audio: 10 * 1024 * 1024,   // 10MB
            document: 10 * 1024 * 1024 // 10MB
        };

        // Allowed MIME types
        this.allowedTypes = {
            image: ['image/jpeg', 'image/png', 'image/gif', 'image/webp'],
            video: ['video/mp4', 'video/webm', 'video/quicktime'],
            audio: ['audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/webm', 'audio/mp4'],
            document: [
                'application/pdf',
                'application/msword',
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                'application/vnd.ms-excel',
                'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'text/plain'
            ]
        };
    }

    /**
     * Determine media type from MIME type
     */
    getMediaType(mimetype) {
        if (mimetype.startsWith('image/')) return 'image';
        if (mimetype.startsWith('video/')) return 'video';
        if (mimetype.startsWith('audio/')) return 'audio';
        return 'document';
    }

    /**
     * Validate file
     */
    validateFile(file) {
        const mediaType = this.getMediaType(file.mimetype);

        // Check MIME type
        if (!this.allowedTypes[mediaType].includes(file.mimetype)) {
            throw new Error(`Tipo de arquivo não permitido: ${file.mimetype}`);
        }

        // Check file size
        if (file.size > this.limits[mediaType]) {
            const limitMB = this.limits[mediaType] / (1024 * 1024);
            throw new Error(`Arquivo muito grande. Limite: ${limitMB}MB`);
        }

        return mediaType;
    }

    /**
     * Generate unique filename
     */
    generateFilename(originalName) {
        const ext = path.extname(originalName);
        const hash = crypto.randomBytes(16).toString('hex');
        const timestamp = Date.now();
        return `${timestamp}_${hash}${ext}`;
    }

    /**
     * Upload media for a quick reply
     */
    async uploadMedia(file, replyId) {
        try {
            // Validate
            const mediaType = this.validateFile(file);

            // Generate unique filename
            const filename = this.generateFilename(file.originalname || file.name);
            const filePath = path.join(this.uploadDir, filename);

            // Move file (if using multer) or write buffer
            if (file.path) {
                // Multer file
                fs.copyFileSync(file.path, filePath); // rename falha entre discos diferentes
                fs.unlinkSync(file.path);
            } else if (file.buffer) {
                // Buffer upload
                fs.writeFileSync(filePath, file.buffer);
            } else {
                throw new Error('Invalid file object');
            }

            // Save to database
            const result = await db.run(
                `INSERT INTO quick_reply_media 
                (reply_id, type, file_path, file_name, mime_type, file_size) 
                VALUES (?, ?, ?, ?, ?, ?)`,
                [
                    replyId,
                    mediaType,
                    filename,
                    file.originalname || file.name,
                    file.mimetype,
                    file.size
                ]
            );

            return {
                id: result.id,
                reply_id: replyId,
                type: mediaType,
                file_path: filename,
                file_name: file.originalname || file.name,
                mime_type: file.mimetype,
                file_size: file.size
            };
        } catch (error) {
            console.error('[QuickReplyMediaService] Error uploading media:', error);
            throw error;
        }
    }

    /**
     * Get media by reply ID
     */
    async getMediaByReplyId(replyId) {
        try {
            const media = await db.all('SELECT * FROM quick_reply_media WHERE reply_id = ?', [replyId]);
            return media;
        } catch (error) {
            console.error('[QuickReplyMediaService] Error getting media:', error);
            throw error;
        }
    }

    /**
     * Get media by ID
     */
    async getMediaById(mediaId) {
        try {
            const media = await db.get('SELECT * FROM quick_reply_media WHERE id = ?', [mediaId]);
            return media;
        } catch (error) {
            console.error('[QuickReplyMediaService] Error getting media by ID:', error);
            throw error;
        }
    }

    /**
     * Delete media
     */
    async deleteMedia(mediaId) {
        try {
            // Get media info
            const media = await this.getMediaById(mediaId);
            if (!media) {
                throw new Error('Media not found');
            }

            // Delete file from disk
            const filePath = path.join(this.uploadDir, media.file_path);
            if (fs.existsSync(filePath)) {
                fs.unlinkSync(filePath);
            }

            // Delete from database
            await db.run('DELETE FROM quick_reply_media WHERE id = ?', [mediaId]);

            return { success: true };
        } catch (error) {
            console.error('[QuickReplyMediaService] Error deleting media:', error);
            throw error;
        }
    }

    /**
     * Get absolute file path for serving
     */
    getFilePath(filename) {
        return path.join(this.uploadDir, path.basename(filename));
    }
}

module.exports = new QuickReplyMediaService();
