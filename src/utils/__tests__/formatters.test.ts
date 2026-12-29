import { describe, it, expect } from 'vitest';
import { formatDateToBrazilian, formatCurrency } from '../formatters';

describe('formatters', () => {
    describe('formatDateToBrazilian', () => {
        it('should format YYYY-MM-DD to DD/MM/YYYY', () => {
            expect(formatDateToBrazilian('2023-12-25')).toBe('25/12/2023');
        });

        it('should return null for null/undefined inputs', () => {
            expect(formatDateToBrazilian(null)).toBeNull();
            expect(formatDateToBrazilian(undefined)).toBeNull();
        });

        it('should handle invalid date strings gracefully', () => {
            // Assuming current impl returns null for invalid formats if split works but Date is invalid
            // Or implementation might throw if split fails, let's see current code:
            // "const [year, month, day] = dateString.split('-')" -> might throw if no string
            // But types say input is string | null.
            expect(formatDateToBrazilian('invalid')).toBeNull();
        });
    });

    describe('formatCurrency', () => {
        it('should format numbers to BRL currency', () => {
            const result = formatCurrency(1234.56);
            // Replace nbsp (char code 160) with space for easier comparison if needed, 
            // or just checking content.
            // Expected: "R$ 1.234,56"
            expect(result).toMatch(/R\$\s1\.234,56/);
        });

        it('should handle zero', () => {
            expect(formatCurrency(0)).toMatch(/R\$\s0,00/);
        });

        it('should handle null/undefined as zero', () => {
            expect(formatCurrency(null)).toMatch(/R\$\s0,00/);
            expect(formatCurrency(undefined)).toMatch(/R\$\s0,00/);
        });
    });
});
