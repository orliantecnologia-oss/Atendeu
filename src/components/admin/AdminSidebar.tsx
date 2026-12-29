import React from 'react';
import { Icon } from '../ui/Icon';

interface AdminSidebarProps {
    activeTab: 'dashboard' | 'subscribers' | 'geo' | 'settings';
    onTabChange: (tab: 'dashboard' | 'subscribers' | 'geo' | 'settings') => void;
    onLogout: () => void;
}

export const AdminSidebar: React.FC<AdminSidebarProps> = ({ activeTab, onTabChange, onLogout }) => {
    const menuItems = [
        { id: 'dashboard', icon: 'dashboard', label: 'Dashboard' },
        { id: 'subscribers', icon: 'groups', label: 'Assinantes' },
        { id: 'geo', icon: 'location_on', label: 'Cloud Map' },
        { id: 'settings', icon: 'settings', label: 'Configurações' },
    ] as const;

    return (
        <aside className="w-64 h-screen bg-slate-950 border-r border-white/5 flex flex-col p-6 shrink-0">
            {/* Logo */}
            <div className="flex items-center gap-3 mb-12 px-2">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center shadow-lg shadow-indigo-500/20">
                    <Icon name="admin_panel_settings" className="text-white" size={24} />
                </div>
                <div>
                    <h2 className="text-white font-black text-lg leading-tight uppercase tracking-tighter">Poder</h2>
                    <p className="text-indigo-400 text-[10px] font-bold uppercase tracking-widest">Absoluto</p>
                </div>
            </div>

            {/* Menu Groups */}
            <div className="flex-1 space-y-8">
                <div>
                    <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest px-4 mb-4">Principal</p>
                    <nav className="space-y-1">
                        {menuItems.map((item) => {
                            const active = activeTab === item.id;
                            return (
                                <button
                                    key={item.id}
                                    onClick={() => onTabChange(item.id)}
                                    className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl transition-all duration-300 group ${active
                                            ? 'bg-indigo-600 text-white shadow-lg shadow-indigo-600/20'
                                            : 'text-slate-400 hover:bg-white/5 hover:text-white'
                                        }`}
                                >
                                    <Icon name={item.icon} size={20} className={`transition-transform duration-300 ${active ? 'scale-110' : 'group-hover:scale-110'}`} />
                                    <span className="text-sm font-bold">{item.label}</span>
                                </button>
                            );
                        })}
                    </nav>
                </div>
            </div>

            {/* Bottom Actions */}
            <div className="mt-auto space-y-4">
                <div className="p-4 rounded-2xl bg-slate-900/50 border border-white/5">
                    <div className="flex items-center gap-3 mb-3">
                        <div className="w-8 h-8 rounded-full overflow-hidden border border-emerald-500/30">
                            <img src="https://ui-avatars.com/api/?name=Admin+Mestre&background=020617&color=10b981" alt="Mestre" />
                        </div>
                        <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">Mestre</p>
                            <p className="text-[9px] text-slate-500 truncate">{JSON.parse(localStorage.getItem('@multbot_user') || '{}').email}</p>
                        </div>
                    </div>
                </div>

                <button
                    onClick={onLogout}
                    className="w-full flex items-center justify-center gap-2 py-4 rounded-2xl bg-rose-500/10 hover:bg-rose-500 text-rose-500 hover:text-white transition-all font-bold text-sm"
                >
                    <Icon name="logout" size={18} />
                    Sair do Painel
                </button>
            </div>
        </aside>
    );
};
