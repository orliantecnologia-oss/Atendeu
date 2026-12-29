export type ActivityModule = 'default' | 'agenda' | 'delivery' | 'sales';

export interface ModuleConfig {
    id: ActivityModule;
    label: string;
    icon: string;
    color: string;
    colorBg: string;
    colorText: string;
    description: string;
    tabs: string[];
}

// Core tabs always visible in every module
const CORE_TABS = [
    'muse',
    'dashboard',
    'whatsapp-bot',
    'personality',
    'knowledge',
    'quick-replies',
    'follow-up',
    'reactive-funnels',
    'live-chat',
    'test-lab',
    'reports',
    'api-config',
    'api-integration',
    'radar',
    'automations',
    'ai-evolution',
    'protection'
];

export const MODULE_CONFIGS: Record<ActivityModule, ModuleConfig> = {
    default: {
        id: 'default',
        label: 'Padrão',
        icon: 'apps',
        color: '#10b981',
        colorBg: 'bg-emerald-50 dark:bg-emerald-900/20',
        colorText: 'text-emerald-600 dark:text-emerald-400',
        description: 'Acesso completo a todas as ferramentas',
        tabs: [
            ...CORE_TABS,
            'broadcast',
            'scheduled-campaigns',
            'leads',
            'calendar',
            'orders',
            'catalog',
            'client-registration'
        ]
    },
    agenda: {
        id: 'agenda',
        label: 'Agenda',
        icon: 'calendar_month',
        color: '#6366f1',
        colorBg: 'bg-indigo-50 dark:bg-indigo-900/20',
        colorText: 'text-indigo-600 dark:text-indigo-400',
        description: 'Consultas, agendamentos e gestão de clientes',
        tabs: [
            ...CORE_TABS,
            'leads',
            'calendar',
            'client-registration'
        ]
    },
    delivery: {
        id: 'delivery',
        label: 'Delivery',
        icon: 'delivery_dining',
        color: '#f97316',
        colorBg: 'bg-orange-50 dark:bg-orange-900/20',
        colorText: 'text-orange-600 dark:text-orange-400',
        description: 'Pedidos, catálogo e entregas',
        tabs: [
            ...CORE_TABS,
            'broadcast',
            'scheduled-campaigns',
            'orders',
            'catalog'
        ]
    },
    sales: {
        id: 'sales',
        label: 'Vendas',
        icon: 'trending_up',
        color: '#3b82f6',
        colorBg: 'bg-blue-50 dark:bg-blue-900/20',
        colorText: 'text-blue-600 dark:text-blue-400',
        description: 'Captação de leads e funil de vendas',
        tabs: [
            ...CORE_TABS,
            'broadcast',
            'scheduled-campaigns',
            'leads',
            'client-registration'
        ]
    }
};

export const getModuleTabs = (module: ActivityModule): string[] => {
    return MODULE_CONFIGS[module]?.tabs ?? MODULE_CONFIGS.default.tabs;
};

export const isTabVisibleInModule = (tabId: string, module: ActivityModule): boolean => {
    return getModuleTabs(module).includes(tabId);
};
