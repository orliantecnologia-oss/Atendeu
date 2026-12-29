import React, { useState } from 'react';
import { Icon } from '../ui/Icon';

interface MobileBottomNavProps {
    activeTab: string;
    onTabChange: (tab: string) => void;
}

const NAV_ITEMS = [
    { id: 'dashboard', icon: 'dashboard', label: 'Home' },
    { id: 'live-chat', icon: 'forum', label: 'Chat' },
    { id: 'leads', icon: 'view_kanban', label: 'Leads' },
    { id: 'reports', icon: 'analytics', label: 'Relatórios' },
    { id: 'more', icon: 'more_horiz', label: 'Mais' }
];

const MORE_ITEMS = [
    { id: 'muse', icon: 'smart_toy', label: 'Muse' },
    { id: 'radar', icon: 'radar', label: 'Radar' },
    { id: 'automations', icon: 'account_tree', label: 'Automações' },
    { id: 'ai-evolution', icon: 'school', label: 'Evolução da IA' },
    { id: 'protection', icon: 'shield', label: 'Proteção' },
    { id: 'whatsapp-bot', icon: 'smartphone', label: 'Conexões' },
    { id: 'broadcast', icon: 'rocket_launch', label: 'Disparos' },
    { id: 'orders', icon: 'receipt_long', label: 'Pedidos' },
    { id: 'calendar', icon: 'calendar_month', label: 'Agenda' },
    { id: 'catalog', icon: 'storefront', label: 'Catálogo' },
    { id: 'personality', icon: 'psychology', label: 'IA' },
    { id: 'knowledge', icon: 'folder_open', label: 'Conhecimento' },
    { id: 'quick-replies', icon: 'bolt', label: 'Resp. Rápidas' },
    { id: 'follow-up', icon: 'autorenew', label: 'Follow-up' },
    { id: 'scheduled-campaigns', icon: 'event', label: 'Agendamentos' },
    { id: 'client-registration', icon: 'person_add', label: 'Clientes' },
    { id: 'test-lab', icon: 'science', label: 'Lab. Teste' },
    { id: 'api-config', icon: 'vpn_key', label: 'Config' }
];

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({ activeTab, onTabChange }) => {
    const [showMore, setShowMore] = useState(false);

    const handleTabPress = (id: string) => {
        if (id === 'more') {
            setShowMore(!showMore);
        } else {
            onTabChange(id);
            setShowMore(false);
        }
    };

    const isActive = (id: string) => {
        if (id === 'more') return showMore || MORE_ITEMS.some(item => item.id === activeTab);
        return activeTab === id;
    };

    return (
        <>
            {/* More Menu */}
            {showMore && (
                <div className="md:hidden fixed inset-0 z-[60] flex flex-col justify-end" onClick={() => setShowMore(false)}>
                    <div className="absolute inset-0 bg-black/30 backdrop-blur-sm" />
                    <div
                        className="relative bg-white dark:bg-[#0f172a] rounded-t-3xl shadow-2xl border-t border-gray-200 dark:border-gray-700 pb-20 pt-3 px-4 max-h-[70vh] overflow-y-auto animate-in slide-in-from-bottom-4 duration-200"
                        onClick={e => e.stopPropagation()}
                    >
                        <div className="w-10 h-1 bg-gray-300 dark:bg-gray-600 rounded-full mx-auto mb-4" />
                        <p className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3 px-1">Todas as ferramentas</p>
                        <div className="grid grid-cols-4 gap-2">
                            {MORE_ITEMS.map(item => (
                                <button
                                    key={item.id}
                                    onClick={() => handleTabPress(item.id)}
                                    className={`flex flex-col items-center gap-1 p-3 rounded-2xl transition-all ${activeTab === item.id
                                            ? 'bg-primary/10 text-primary'
                                            : 'text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-800 active:scale-95'
                                        }`}
                                >
                                    <Icon name={item.icon} size={22} />
                                    <span className="text-[9px] font-bold text-center leading-tight">{item.label}</span>
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {/* Bottom Navigation Bar */}
            <nav className="md:hidden fixed bottom-0 left-0 right-0 z-50 bg-white/95 dark:bg-[#020617]/95 backdrop-blur-xl border-t border-gray-200 dark:border-gray-800 safe-area-bottom">
                <div className="flex items-stretch justify-around h-16 max-w-md mx-auto">
                    {NAV_ITEMS.map(item => {
                        const active = isActive(item.id);
                        return (
                            <button
                                key={item.id}
                                onClick={() => handleTabPress(item.id)}
                                className={`flex flex-col items-center justify-center gap-0.5 flex-1 transition-all active:scale-90 relative ${active ? 'text-primary' : 'text-gray-400 dark:text-gray-500'
                                    }`}
                            >
                                {active && item.id !== 'more' && (
                                    <div className="absolute -top-0.5 w-6 h-0.5 bg-primary rounded-full" />
                                )}
                                <Icon name={item.icon} size={22} className={active ? 'text-primary' : ''} />
                                <span className={`text-[9px] font-bold ${active ? 'text-primary' : ''}`}>{item.label}</span>
                            </button>
                        );
                    })}
                </div>
            </nav>
        </>
    );
};
