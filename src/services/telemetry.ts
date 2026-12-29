import { ErrorLog, LogLevel, TelemetryEvent } from '../types';

// --- TELEMETRY & OBSERVABILITY SERVICE ---
export const TelemetryService = {
    log: (level: LogLevel, message: string, context?: any) => {
        const timestamp = new Date().toISOString();
        // const logEntry: ErrorLog = { message, context, severity: level, timestamp }; // Not persisting yet, just structure

        if (level === 'error') {
            console.error(`[${timestamp}] [ERROR] ${message}`, context);
        } else if (level === 'warn') {
            console.warn(`[${timestamp}] [WARN] ${message}`, context);
        } else {
            console.log(`[${timestamp}] [${level.toUpperCase()}] ${message}`, context || '');
        }
    },

    trackEvent: (eventName: string, properties?: Record<string, any>) => {
        const timestamp = new Date().toISOString();
        console.debug(`[${timestamp}] [ANALYTICS] Event: ${eventName}`, properties);
    },

    measurePromise: async <T>(promise: Promise<T>, operationName: string): Promise<T> => {
        const start = performance.now();
        try {
            const result = await promise;
            const duration = performance.now() - start;
            TelemetryService.log('info', `Performance: ${operationName} completed`, { durationMs: duration });
            return result;
        } catch (error) {
            const duration = performance.now() - start;
            TelemetryService.log('error', `Performance: ${operationName} failed`, { durationMs: duration, error });
            throw error;
        }
    }
};
