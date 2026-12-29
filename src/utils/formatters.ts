export const getTodayDateString = (): string => new Date().toISOString().split('T')[0];
export const generateId = (): string => Date.now().toString(36) + Math.random().toString(36).substring(2);

export const formatDateToBrazilian = (dateString?: string | null): string | null => {
    if (!dateString) return null;
    try {
        const [year, month, day] = dateString.split('-');
        const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
        if (isNaN(date.getTime())) return null;
        return date.toLocaleDateString('pt-BR', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' });
    } catch (e) {
        return null;
    }
};

export const formatCurrency = (value: number | undefined | null): string => {
    return (value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
};
