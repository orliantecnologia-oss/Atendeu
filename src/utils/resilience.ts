import { TelemetryService } from '../services/telemetry';

// --- RETRY LOGIC HELPER ---
export async function retryOperation<T>(
    operation: () => Promise<T>,
    operationName: string,
    maxRetries: number = 3,
    initialDelay: number = 2000
): Promise<T> {
    let lastError: any;

    for (let i = 0; i < maxRetries; i++) {
        try {
            return await operation();
        } catch (error: any) {
            lastError = error;
            // Check for retryable errors: 503 (Service Unavailable), 429 (Too Many Requests), or specific messages
            const isRetryable =
                error.status === 503 ||
                error.status === 429 ||
                error.status === 500 ||
                (error.message &&
                    (error.message.toLowerCase().includes('overloaded') ||
                        error.message.toLowerCase().includes('quota') ||
                        error.message.toLowerCase().includes('timeout') ||
                        error.message.toLowerCase().includes('internal error')));

            if (!isRetryable || i === maxRetries - 1) {
                throw error;
            }

            const delay = initialDelay * Math.pow(2, i);
            TelemetryService.log(
                'warn',
                `[Retry] ${operationName} failed (Attempt ${i + 1}/${maxRetries}). Retrying in ${delay}ms...`,
                { error: error.message }
            );
            await new Promise((resolve) => setTimeout(resolve, delay));
        }
    }
    throw lastError;
}
