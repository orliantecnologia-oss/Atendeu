import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Icon } from '../ui/Icon';
import { isTabVisibleInModule, MODULE_CONFIGS, ActivityModule } from '../../utils/modules';
import { usePreferences } from '../../hooks/usePreferences';

interface CommandItem {
    id: string;
    label: string;
    icon: string;
    category: 'navigate' | 'action' | 'module';
    action: () => void;
    keywords?: string[];
}

interface CommandPaletteProps {
    onNavigate: (tab: string) => void;
}

const TAB_LABELS: Record<string, { label: string; icon: string; keywords: string[] }> = {
    muse: { label: 'Muse e WhatsApp', icon: 'smart_toy', keywords: ['muse', 'qr', 'conectar', 'autorizar'] },
    dashboard: { label: 'Dashboard', icon: 'dashboard', keywords: ['inicio', 'home', 'painel'] },
    'whatsapp-bot': { label: 'WhatsApp Bot', icon: 'smart_toy', keywords: ['bot', 'whatsapp', 'configurar'] },
    'test-lab': { label: 'Laboratório', icon: 'science', keywords: ['teste', 'lab', 'testar'] },
    broadcast: { label: 'Disparo em Massa', icon: 'campaign', keywords: ['broadcast', 'massa', 'enviar'] },
    personality: { label: 'Personalidade', icon: 'psychology', keywords: ['persona', 'tom', 'voz'] },
    'api-config': { label: 'Configuração API', icon: 'api', keywords: ['api', 'chave', 'key'] },
    knowledge: { label: 'Base de Conhecimento', icon: 'menu_book', keywords: ['conhecimento', 'treinamento', 'docs'] },
    leads: { label: 'Kanban de Leads', icon: 'view_kanban', keywords: ['leads', 'kanban', 'funil'] },
    'client-registration': { label: 'Cadastro de Clientes', icon: 'person_add', keywords: ['cliente', 'cadastro', 'registro'] },
    'live-chat': { label: 'Chat Ao Vivo', icon: 'chat', keywords: ['chat', 'conversa', 'atendimento'] },
    'follow-up': { label: 'Follow-Up', icon: 'replay', keywords: ['followup', 'recuperacao', 'follow'] },
    'quick-replies': { label: 'Respostas Rápidas', icon: 'quickreply', keywords: ['resposta', 'rapida', 'quick'] },
    'scheduled-campaigns': { label: 'Disparos Agendados', icon: 'event', keywords: ['agenda', 'campanha', 'agendar', 'disparo'] },
    catalog: { label: 'Catálogo', icon: 'storefront', keywords: ['catalogo', 'produto', 'loja'] },
    orders: { label: 'Pedidos', icon: 'shopping_bag', keywords: ['pedido', 'venda', 'order'] },
    calendar: { label: 'Calendário', icon: 'calendar_month', keywords: ['calendario', 'consulta', 'agenda'] },
    radar: { label: 'Radar', icon: 'radar', keywords: ['esperando', 'urgente', 'parado', 'esfriando'] },
    automations: { label: 'Automações', icon: 'account_tree', keywords: ['regra', 'quando', 'gatilho', 'webhook'] },
    'ai-evolution': { label: 'Evolução da IA', icon: 'school', keywords: ['ensinar', 'custo', 'gasto', 'aprender'] },
    protection: { label: 'Proteção & Ritmo', icon: 'shield', keywords: ['horario', 'limite', 'bloqueio', 'aquecimento'] }
};

export const CommandPalette: React.FC<CommandPaletteProps> = ({ onNavigate }) => {
    const [isOpen, setIsOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [selectedIndex, setSelectedIndex] = useState(0);
    const inputRef = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const { preferences, setPreferences } = usePreferences();

    const activeModule = ((preferences as any).activeModule || 'default') as ActivityModule;

    // Ctrl+K / Cmd+K to toggle
    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
                e.preventDefault();
                setIsOpen(prev => !prev);
                setQuery('');
                setSelectedIndex(0);
            }
            if (e.key === 'Escape') {
                setIsOpen(false);
            }
        };
        document.addEventListener('keydown', handler);
        return () => document.removeEventListener('keydown', handler);
    }, []);

    // Focus input when opened
    useEffect(() => {
        if (isOpen) {
            setTimeout(() => inputRef.current?.focus(), 50);
        }
    }, [isOpen]);

    const handleNavigate = useCallback((tab: string) => {
        onNavigate(tab);
        setIsOpen(false);
    }, [onNavigate]);

    const handleModuleSwitch = useCallback((module: ActivityModule) => {
        setPreferences((prev: any) => ({ ...prev, activeModule: module }));
        setIsOpen(false);
    }, [setPreferences]);

    const commands: CommandItem[] = useMemo(() => {
        const items: CommandItem[] = [];

        // Navigation commands
        Object.entries(TAB_LABELS).forEach(([tab, info]) => {
            if (isTabVisibleInModule(tab, activeModule)) {
                items.push({
                    id: `nav-${tab}`,
                    label: info.label,
                    icon: info.icon,
                    category: 'navigate',
                    action: () => handleNavigate(tab),
                    keywords: info.keywords
                });
            }
        });

        // Module switch commands  
        Object.entries(MODULE_CONFIGS).forEach(([key, config]) => {
            items.push({
                id: `mod-${key}`,
                label: `Módulo: ${config.label}`,
                icon: config.icon,
                category: 'module',
                action: () => handleModuleSwitch(key as ActivityModule),
                keywords: [config.label.toLowerCase(), 'modulo', 'trocar']
            });
        });

        return items;
    }, [activeModule, handleNavigate, handleModuleSwitch]);

    const filtered = useMemo(() => {
        if (!query.trim()) return commands;
        const q = query.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        return commands.filter(cmd => {
            const label = cmd.label.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            return label.includes(q) || cmd.keywords?.some(kw => kw.includes(q));
        });
    }, [commands, query]);

    // Keyboard navigation
    useEffect(() => {
        setSelectedIndex(0);
    }, [query]);

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'ArrowDown') {
            e.preventDefault();
            setSelectedIndex(prev => Math.min(prev + 1, filtered.length - 1));
        } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setSelectedIndex(prev => Math.max(prev - 1, 0));
        } else if (e.key === 'Enter' && filtered[selectedIndex]) {
            e.preventDefault();
            filtered[selectedIndex].action();
        }
    };

    // Scroll selected into view
    useEffect(() => {
        const el = listRef.current?.children[selectedIndex] as HTMLElement;
        el?.scrollIntoView({ block: 'nearest' });
    }, [selectedIndex]);

    if (!isOpen) return null;

    const categoryLabels: Record<string, string> = {
        navigate: '📍 Navegação',
        module: '🧩 Módulos',
        action: '⚡ Ações'
    };

    const grouped: Record<string, CommandItem[]> = {};
    filtered.forEach(cmd => {
        if (!grouped[cmd.category]) grouped[cmd.category] = [];
        grouped[cmd.category].push(cmd);
    });

    return (
        <div className="fixed inset-0 z-[9999] flex items-start justify-center pt-[15vh]" onClick={() => setIsOpen(false)}>
            {/* Backdrop */}
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />

            {/* Modal */}
            <div
                className="relative w-full max-w-[560px] bg-white dark:bg-[#1e293b] rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-700 overflow-hidden animate-in zoom-in-95 duration-150"
                onClick={e => e.stopPropagation()}
            >
                {/* Search Input */}
                <div className="flex items-center gap-3 px-5 py-4 border-b border-gray-100 dark:border-gray-800">
                    <Icon name="search" size={22} className="text-gray-400" />
                    <input
                        ref={inputRef}
                        type="text"
                        value={query}
                        onChange={e => setQuery(e.target.value)}
                        onKeyDown={handleKeyDown}
                        placeholder="Pesquisar comandos, páginas ou módulos..."
                        className="flex-1 bg-transparent text-gray-800 dark:text-white placeholder:text-gray-400 outline-none text-base font-medium"
                    />
                    <kbd className="hidden sm:inline px-2 py-0.5 bg-gray-100 dark:bg-gray-800 text-gray-400 text-[10px] font-mono rounded border border-gray-200 dark:border-gray-700">ESC</kbd>
                </div>

                {/* Results */}
                <div ref={listRef} className="max-h-[360px] overflow-y-auto custom-scrollbar py-2">
                    {filtered.length === 0 ? (
                        <div className="flex flex-col items-center justify-center py-10 text-gray-400 gap-2">
                            <Icon name="search_off" size={32} className="opacity-30" />
                            <p className="text-sm">Nenhum resultado para &quot;{query}&quot;</p>
                        </div>
                    ) : (
                        Object.entries(grouped).map(([category, items]) => (
                            <div key={category}>
                                <p className="px-5 py-1.5 text-[10px] font-bold uppercase tracking-widest text-gray-400">
                                    {categoryLabels[category] || category}
                                </p>
                                {items.map(cmd => {
                                    const globalIdx = filtered.indexOf(cmd);
                                    const isSelected = globalIdx === selectedIndex;
                                    return (
                                        <button
                                            key={cmd.id}
                                            onClick={cmd.action}
                                            onMouseEnter={() => setSelectedIndex(globalIdx)}
                                            className={`w-full flex items-center gap-3 px-5 py-2.5 text-left transition-colors ${isSelected ? 'bg-primary/10 text-primary' : 'text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800'
                                                }`}
                                        >
                                            <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${isSelected ? 'bg-primary/20 text-primary' : 'bg-gray-100 dark:bg-gray-800 text-gray-400'}`}>
                                                <Icon name={cmd.icon} size={18} />
                                            </div>
                                            <span className="font-medium text-sm flex-1">{cmd.label}</span>
                                            {isSelected && (
                                                <kbd className="px-1.5 py-0.5 bg-primary/10 text-primary text-[10px] font-mono rounded">↵</kbd>
                                            )}
                                        </button>
                                    );
                                })}
                            </div>
                        ))
                    )}
                </div>

                {/* Footer */}
                <div className="flex items-center justify-between px-5 py-2.5 border-t border-gray-100 dark:border-gray-800 bg-gray-50 dark:bg-gray-800/50 text-[10px] text-gray-400">
                    <div className="flex items-center gap-4">
                        <span className="flex items-center gap-1"><kbd className="px-1 bg-gray-200 dark:bg-gray-700 rounded">↑↓</kbd> navegar</span>
                        <span className="flex items-center gap-1"><kbd className="px-1 bg-gray-200 dark:bg-gray-700 rounded">↵</kbd> selecionar</span>
                    </div>
                    <span className="flex items-center gap-1"><kbd className="px-1 bg-gray-200 dark:bg-gray-700 rounded">Ctrl</kbd>+<kbd className="px-1 bg-gray-200 dark:bg-gray-700 rounded">K</kbd></span>
                </div>
            </div>
        </div>
    );
};
