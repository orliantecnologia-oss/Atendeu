// --- THEME COLORS ---
export const THEME_COLORS = {
    light: {
        primary: '#7C3AED', // Violet 600
        primaryLight: '#8B5CF6', // Violet 500
        secondary: '#F1F5F9', // Slate 100
        income: '#059669', // Emerald 600
        expense: '#DC2626', // Red 600
        warning: '#D97706', // Amber 600
        text: '#020617', // Slate 950 (Darker than 900)
        textSecondary: '#334155', // Slate 700 (Darker than 600)
        cardBg: '#FFFFFF',
        border: '#94A3B8', // Slate 400 (Darker than 300)
        goal: '#1D4ED8', // Blue 700 (Darker than 600)
        goalLight: '#3B82F6', // Blue 500
        goalChartBg: 'rgba(29, 78, 216, 0.25)',
        pie: ['#7C3AED', '#059669', '#D97706', '#DC2626', '#1D4ED8', '#8B5CF6']
    },
    dark: {
        primary: '#A78BFA', // Violet 400
        primaryLight: '#C4B5FD', // Violet 300
        secondary: '#020617', // Slate 950
        income: '#34D399', // Emerald 400
        expense: '#F87171', // Red 400
        warning: '#FBBF24', // Amber 400
        text: '#F8FAFC', // Slate 50
        textSecondary: '#E2E8F0', // Slate 200 (Lighter than 300)
        cardBg: '#1E293B', // Slate 800
        border: '#64748B', // Slate 500 (Lighter than 600 for visibility)
        goal: '#60A5FA',
        goalLight: '#93C5FD',
        goalChartBg: 'rgba(96, 165, 250, 0.3)',
        pie: ['#A78BFA', '#34D399', '#FBBF24', '#F87171', '#60A5FA', '#C4B5FD']
    }
};

export const ALL_DASHBOARD_WIDGETS: any[] = [
    {
        id: 'balance',
        name: 'Saldo Disponível',
        defaultOrder: 0,
        defaultSpan: 'md:col-span-1 lg:col-span-1',
        description: 'Mostra seu saldo líquido atual.'
    },
    {
        id: 'dailySummary',
        name: 'Resumo Diário',
        defaultOrder: 1,
        defaultSpan: 'md:col-span-1 lg:col-span-1',
        description: 'Entradas e saídas de hoje.'
    },
    {
        id: 'billsDue',
        name: 'Contas a Vencer',
        defaultOrder: 2,
        defaultSpan: 'lg:col-span-1',
        description: 'Contas pendentes nos próximos 7 dias.'
    },
    {
        id: 'expensesByCategory',
        name: 'Gastos/Categoria',
        defaultOrder: 5,
        defaultSpan: 'lg:col-span-1',
        description: 'Gráfico de pizza dos gastos por categoria.'
    },
    {
        id: 'incomesBySource',
        name: 'Recebimentos/Fonte',
        defaultOrder: 6,
        defaultSpan: 'lg:col-span-1',
        description: 'Gráfico de pizza dos recebimentos por fonte.'
    },
    {
        id: 'billsByDescription',
        name: 'Contas/Descrição',
        defaultOrder: 7,
        defaultSpan: 'lg:col-span-1',
        description: 'Gráfico de pizza das contas por descrição (total).'
    },
    {
        id: 'goalsProgress',
        name: 'Progresso das Metas',
        defaultOrder: 8,
        defaultSpan: 'md:col-span-2 lg:col-span-3',
        description: 'Gráfico de linha do progresso das suas metas.'
    }
];
