import React from 'react';
import { usePreferences } from '../../hooks/usePreferences';
import { Icon } from '../ui/Icon';
import { isTabVisibleInModule, MODULE_CONFIGS, ActivityModule } from '../../utils/modules';
import { NotificationBell } from '../common/NotificationBell';

interface SidebarProps {
    activeTab: string;
    onTabChange: (tab: string) => void;
    isOpen: boolean;
    onClose: () => void;
    onPrefs: () => void;
    onBackup?: () => void;
    onRestore?: (e: any) => void;
    onExport?: () => void;
    fileInputRef?: React.RefObject<HTMLInputElement>;
    isLocked?: boolean;
}

const MENU_CATEGORIES = [
    { id: 'main', label: 'Início' },
    { id: 'ai', label: 'Atendimento & IA' },
    { id: 'business', label: 'Gestão Comercial' },
    { id: 'marketing', label: 'Marketing' },
    { id: 'admin', label: 'Administração' }
];

const ALL_TABS = [
    // Principal
    { id: 'dashboard', icon: 'dashboard', label: 'Dashboard', category: 'main' },
    { id: 'whatsapp-bot', icon: 'smartphone', label: 'Conexões', category: 'main' },
    { id: 'live-chat', icon: 'forum', label: 'Chat Interno', category: 'main' },
    { id: 'radar', icon: 'radar', label: 'Radar', category: 'main' },

    // Atendimento & IA
    { id: 'personality', icon: 'psychology', label: 'Personalidade & IA', category: 'ai' },
    { id: 'knowledge', icon: 'folder_open', label: 'Base de Conhecimento', category: 'ai' },
    { id: 'quick-replies', icon: 'bolt', label: 'Respostas Rápidas', category: 'ai' },
    { id: 'ai-evolution', icon: 'school', label: 'Evolução da IA', category: 'ai' },
    { id: 'protection', icon: 'shield', label: 'Proteção & Ritmo', category: 'ai' },

    // Gestão Comercial
    { id: 'calendar', icon: 'calendar_month', label: 'Agenda / Consultas', category: 'business' },
    { id: 'orders', icon: 'receipt_long', label: 'Pedidos / Delivery', category: 'business' },
    { id: 'leads', icon: 'view_kanban', label: 'Gestão de Leads', category: 'business' },
    { id: 'catalog', icon: 'storefront', label: 'Catálogo Produtos', category: 'business' },
    { id: 'client-registration', icon: 'person_add', label: 'Cadastrar Cliente', category: 'business' },
    { id: 'follow-up', icon: 'autorenew', label: 'Follow-up', category: 'business' },
    { id: 'reactive-funnels', icon: 'center_focus_strong', label: 'Funis Reativos', category: 'business' },
    { id: 'automations', icon: 'account_tree', label: 'Automações', category: 'business' },

    // Marketing
    { id: 'broadcast', icon: 'rocket_launch', label: 'Disparos em Massa', category: 'marketing' },
    { id: 'scheduled-campaigns', icon: 'event', label: 'Disparos Agendados', category: 'marketing' },

    // Administração
    { id: 'reports', icon: 'analytics', label: 'Relatórios', category: 'admin' },
    { id: 'test-lab', icon: 'science', label: 'Lab. de Teste', category: 'admin' },
    { id: 'api-config', icon: 'settings', label: 'Configurações', category: 'admin' },
    { id: 'api-integration', icon: 'developer_mode', label: 'Desenvolvedores & API', category: 'admin' }
];

export const Sidebar: React.FC<SidebarProps> = ({ activeTab, onTabChange, isOpen, onClose, onPrefs, isLocked }) => {
    const { currentThemeColors, preferences } = usePreferences();
    const [isCollapsed, setIsCollapsed] = React.useState(false);
    const [openCategories, setOpenCategories] = React.useState<Record<string, boolean>>({
        main: true,
        ai: !isLocked, // Iniciar fechado se estiver travado para focar no Paywall
        business: !isLocked,
        marketing: !isLocked,
        admin: !isLocked
    });

    const activeModule = ((preferences as any).activeModule || 'default') as ActivityModule;
    const moduleConfig = MODULE_CONFIGS[activeModule] || MODULE_CONFIGS.default;

    // Filter tabs based on active module
    const tabs = ALL_TABS.filter(tab => isTabVisibleInModule(tab.id, activeModule));

    const toggleCategory = (id: string) => {
        if (isCollapsed) return;
        setOpenCategories(prev => ({
            ...prev,
            [id]: !prev[id]
        }));
    };

    // Auto-open category when tab changes if needed
    React.useEffect(() => {
        const activeTabConfig = ALL_TABS.find(t => t.id === activeTab);
        if (activeTabConfig && !openCategories[activeTabConfig.category]) {
            setOpenCategories(prev => ({ ...prev, [activeTabConfig.category]: true }));
        }
    }, [activeTab]);

    return (
        <aside
            className={`
                fixed top-0 left-0 z-40 h-screen transition-all duration-300 ease-in-out
                ${isOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'}
                md:relative md:translate-x-0 md:shadow-none
                ${isCollapsed ? 'w-16' : 'w-16 lg:w-60'} flex-shrink-0
                glass-panel border-r border-border-color dark:border-white/10 flex flex-col justify-between
                ${isLocked ? 'pointer-events-none filter grayscale opacity-50 select-none' : 'pointer-events-auto'}
            `}
        >
            <div className="h-full flex flex-col pt-2">
                {/* Logo Area */}
                <div className="h-16 flex items-center justify-center border-b border-border-color dark:border-[#1E293B] gap-3 relative shrink-0">
                    <div
                        className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 transition-colors duration-300"
                        style={{
                            backgroundColor: moduleConfig.color,
                            boxShadow: `0 0 15px ${moduleConfig.color}80`
                        }}
                    >
                        <Icon name="smart_toy" className="text-white text-xl" />
                    </div>
                    {!isCollapsed && (
                        <span className="text-lg font-bold text-text-color dark:text-white hidden lg:block tracking-tight animate-fade-in whitespace-nowrap">
                            MultBot IA
                        </span>
                    )}

                    <button
                        onClick={() => setIsCollapsed(!isCollapsed)}
                        className="absolute -right-3 top-1/2 -translate-y-1/2 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-full w-5 h-5 flex items-center justify-center shadow-sm text-gray-500 hover:text-primary transition-colors hidden lg:flex hover:scale-110 z-50"
                    >
                        <Icon name={isCollapsed ? 'chevron_right' : 'chevron_left'} className="text-[10px]" />
                    </button>
                </div>

                {/* Module indicator (visible when sidebar is expanded) */}
                {!isCollapsed && (
                    <div className="hidden lg:flex items-center gap-2 px-4 py-2.5 border-b border-border-color dark:border-[#1E293B]">
                        <div
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: moduleConfig.color }}
                        />
                        <span
                            className="text-[10px] font-bold uppercase tracking-widest truncate"
                            style={{ color: moduleConfig.color }}
                        >
                            {moduleConfig.label}
                        </span>
                    </div>
                )}

                {/* Navigation */}
                <nav className="flex-1 overflow-y-auto py-4 px-3 custom-scrollbar flex flex-col gap-6">
                    {MENU_CATEGORIES.map(category => {
                        const categoryTabs = tabs.filter(tab => tab.category === category.id);
                        if (categoryTabs.length === 0) return null;
                        const isOpen = openCategories[category.id] !== false;

                        return (
                            <div key={category.id} className="space-y-1">
                                {!isCollapsed && (
                                    <button
                                        onClick={() => toggleCategory(category.id)}
                                        className="w-full flex items-center justify-between px-3 mb-2 group/cat transition-colors hover:opacity-80"
                                    >
                                        <span className="text-[10px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-[0.2em]">
                                            {category.label}
                                        </span>
                                        <Icon
                                            name={isOpen ? 'expand_more' : 'chevron_right'}
                                            className={`text-[10px] text-gray-400 transition-transform duration-200 ${isOpen ? '' : '-rotate-90'}`}
                                        />
                                    </button>
                                )}
                                {isCollapsed && (
                                    <div className="h-px bg-gray-100 dark:bg-white/5 mx-2 mb-4" />
                                )}
                                <div
                                    className={`
                                        space-y-1 transition-all duration-300 ease-in-out origin-top border-l border-transparent
                                        ${!isCollapsed && !isOpen ? 'max-h-0 opacity-0 overflow-hidden scale-y-95' : 'max-h-[640px] opacity-100 scale-y-100'}
                                    `}
                                >
                                    {categoryTabs.map((tab) => {
                                        const active = activeTab === tab.id;
                                        return (
                                            <button
                                                key={tab.id}
                                                onClick={() => onTabChange(tab.id as any)}
                                                title={isCollapsed ? tab.label : ''}
                                                className={`
                                                    w-full flex items-center gap-3 px-3 py-2 rounded-xl transition-all duration-200 group relative
                                                    ${active
                                                        ? 'bg-primary/10 text-primary font-bold shadow-sm border border-primary/10'
                                                        : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-white/5 hover:text-gray-900 dark:hover:text-white'
                                                    }
                                                    ${isCollapsed ? 'justify-center px-0 h-10' : ''}
                                                `}
                                            >
                                                {/* Active Indicator */}
                                                {active && (
                                                    <div className="absolute left-0 top-1/2 -translate-y-1/2 w-0.5 h-5 bg-primary rounded-r-full" />
                                                )}

                                                <Icon
                                                    name={tab.icon}
                                                    className={`text-xl transition-transform group-hover:scale-110 ${active ? 'text-primary' : ''} flex-shrink-0`}
                                                />
                                                {!isCollapsed && (
                                                    <span className="text-[13px] font-medium hidden lg:block whitespace-nowrap tracking-tight">{tab.label}</span>
                                                )}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })}
                </nav>
            </div>
        </aside>
    );
};
