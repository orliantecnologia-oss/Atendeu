const winston = require('winston');
const path = require('path');
const fs = require('fs');

const { combine, timestamp, printf, colorize, json } = winston.format;

const logFormat = printf(({ level, message, timestamp, ...meta }) => {
    return `${timestamp} [${level}]: ${message} ${Object.keys(meta).length ? JSON.stringify(meta) : ''}`;
});

// Use USER_DATA_PATH for logs in production (Program Files is read-only)
const logDir = path.join(require('../config').DATA_DIR, 'logs');
if (!fs.existsSync(logDir)) {
    try { fs.mkdirSync(logDir, { recursive: true }); } catch { /* ignore */ }
}

const logger = winston.createLogger({
    level: process.env.LOG_LEVEL || 'info',
    format: combine(timestamp(), json()),
    transports: [
        new winston.transports.File({ filename: path.join(logDir, 'error.log'), level: 'error', maxsize: 5e6, maxFiles: 3 }),
        new winston.transports.File({ filename: path.join(logDir, 'combined.log'), maxsize: 10e6, maxFiles: 5 }),
    ],
});

// If we're not in production then log to the `console` with the format:
if (process.env.NODE_ENV !== 'production') {
    logger.add(
        new winston.transports.Console({
            format: combine(colorize(), timestamp(), logFormat),
        })
    );
}

module.exports = { logger };
