import React, { useState, useRef, useEffect } from 'react';
import { clearSession } from '../../services/api';
import { usePreferences } from '../../hooks/usePreferences';
import { Icon } from '../ui/Icon';
import { MODULE_CONFIGS, ActivityModule } from '../../utils/modules';
import { NotificationBell } from '../common/NotificationBell';
import { useToast } from '../../hooks/useToast';

interface TopBarProps {
    title: string;
    onToggleSidebar: () => void;
    onAdd: () => void;
    hideAddButton?: boolean;
    onExport?: () => void;
    onBackup?: () => void;
    onRestore?: (e: any) => void;
}

const LicenseCountdown = () => {
    const [timeLeft, setTimeLeft] = useState<{ days: number, hours: number, minutes: number, seconds: number } | null>(null);
    const [urgency, setUrgency] = useState<'normal' | 'warning' | 'critical'>('normal');

    useEffect(() => {
        const trialText = localStorage.getItem('@multbot_trial_ends');
        if (!trialText) return;

        let endTime = Number(trialText);
        if (isNaN(endTime)) {
            endTime = new Date(trialText).getTime();
        }

        const isAdmin = localStorage.getItem('@multbot_admin_logged');
        if (isAdmin) return;

        const calculateTimeLeft = () => {
            const difference = endTime - Date.now();
            if (difference > 0) {
                const d = Math.floor(difference / (1000 * 60 * 60 * 24));
                const h = Math.floor((difference / (1000 * 60 * 60)) % 24);
                const m = Math.floor((difference / 1000 / 60) % 60);
                const s = Math.floor((difference / 1000) % 60);

                setTimeLeft({ days: d, hours: h, minutes: m, seconds: s });

                // Lógica de Urgência
                if (d === 0 && h < 2) setUrgency('critical');
                else if (d === 0 && h < 12) setUrgency('warning');
                else setUrgency('normal');

            } else {
                setTimeLeft({ days: 0, hours: 0, minutes: 0, seconds: 0 });
                setUrgency('critical');
                if (difference > -2000) {
                    window.location.reload();
                }
            }
        };

        calculateTimeLeft();
        const timer = setInterval(calculateTimeLeft, 1000);
        return () => clearInterval(timer);
    }, []);

    if (!timeLeft) return null;

    const f = (n: number) => n.toString().padStart(2, '0');

    return (
        <div className={`flex items-center gap-3 px-3 py-2 rounded-xl transition-all duration-500 cursor-default border-2 overflow-hidden relative group shadow-lg ${urgency === 'critical'
                ? 'bg-red-50 dark:bg-red-900/20 border-red-500/40 shadow-red-500/10'
                : urgency === 'warning'
                    ? 'bg-amber-50 dark:bg-amber-900/20 border-amber-500/40 shadow-amber-500/10'
                    : 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-500/40 shadow-emerald-500/10'
            }`} title="Tempo restante da sua licença">
            {/* Background Glow */}
            <div className={`absolute inset-0 opacity-25 blur-2xl transition-all ${urgency === 'critical' ? 'bg-red-500 animate-pulse' : urgency === 'warning' ? 'bg-amber-500' : 'bg-emerald-500'
                }`}></div>

            <div className={`flex items-center gap-2 relative z-10 ${urgency === 'critical' ? 'text-red-600 dark:text-red-400' : urgency === 'warning' ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'
                }`}>
                <Icon name={urgency === 'critical' ? 'timer_off' : 'verified_user'} size={22} className={`hidden sm:block ${urgency === 'critical' ? 'animate-bounce' : ''}`} />
                <span className="hidden 2xl:block text-[11px] font-black uppercase tracking-[0.2em] opacity-90 mt-0.5">
                    TEMPO DE LICENÇA:
                </span>
            </div>

            <div className={`flex items-baseline gap-1.5 font-mono text-sm sm:text-lg tracking-tighter font-black relative z-10 ${urgency === 'critical' ? 'text-red-700 dark:text-red-400' : 'text-gray-900 dark:text-white'
                }`}>
                {timeLeft.days > 0 && <span className="mr-1">{f(timeLeft.days)}D</span>}
                <span>{f(timeLeft.hours)}:{f(timeLeft.minutes)}:{f(timeLeft.seconds)}</span>
            </div>

            {/* Progression Bar at bottom */}
            <div className="absolute bottom-0 left-0 h-1 bg-black/5 dark:bg-white/5 w-full">
                <div className={`h-full transition-all duration-1000 ${urgency === 'critical' ? 'bg-red-500 w-[10%]' : urgency === 'warning' ? 'bg-amber-500 w-[40%]' : 'bg-emerald-500 w-full'
                    }`}></div>
            </div>
        </div>
    );
};

const ModuleSwitcher: React.FC = () => {
    const { preferences, setPreferences } = usePreferences();
    const [isOpen, setIsOpen] = useState(false);
    const dropdownRef = useRef<HTMLDivElement>(null);

    const activeModule = (preferences as any).activeModule || 'default';
    const activeConfig = MODULE_CONFIGS[activeModule as ActivityModule] || MODULE_CONFIGS.default;

    useEffect(() => {
        const handleClickOutside = (e: MouseEvent) => {
            if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
                setIsOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const handleModuleChange = (moduleId: ActivityModule) => {
        setPreferences((prev: any) => ({ ...prev, activeModule: moduleId }));
        setIsOpen(false);
    };

    return (
        <div className="relative" ref={dropdownRef}>
            <button
                onClick={() => setIsOpen(!isOpen)}
                className="flex items-center gap-2 px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600 transition-all duration-200 bg-white dark:bg-gray-800 shadow-sm hover:shadow group"
                title="Trocar módulo de atividade"
            >
                <div
                    className="w-7 h-7 rounded-lg flex items-center justify-center transition-colors"
                    style={{ backgroundColor: activeConfig.color + '18', color: activeConfig.color }}
                >
                    <Icon name={activeConfig.icon} className="text-base" />
                </div>
                <span className="text-sm font-semibold text-gray-700 dark:text-gray-200 hidden sm:block">
                    {activeConfig.label}
                </span>
                <Icon
                    name="expand_more"
                    className={`text-gray-400 text-sm transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
                />
            </button>

            {isOpen && (
                <div className="absolute top-full left-0 mt-2 w-64 bg-white dark:bg-gray-800 rounded-2xl shadow-xl border border-gray-100 dark:border-gray-700 overflow-hidden z-50 animate-fade-in">
                    <div className="p-2">
                        <p className="px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-gray-400">
                            Modo de Atividade
                        </p>
                        {Object.values(MODULE_CONFIGS).map((config) => {
                            const isActive = config.id === activeModule;
                            return (
                                <button
                                    key={config.id}
                                    onClick={() => handleModuleChange(config.id)}
                                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-150 text-left group/item
                                        ${isActive
                                            ? 'bg-gray-100 dark:bg-gray-700/50'
                                            : 'hover:bg-gray-50 dark:hover:bg-gray-700/30'
                                        }
                                    `}
                                >
                                    <div
                                        className="w-9 h-9 rounded-xl flex items-center justify-center transition-all shrink-0"
                                        style={{
                                            backgroundColor: config.color + (isActive ? '25' : '12'),
                                            color: config.color
                                        }}
                                    >
                                        <Icon name={config.icon} className="text-lg" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-2">
                                            <span className={`text-sm font-semibold ${isActive ? 'text-gray-900 dark:text-white' : 'text-gray-700 dark:text-gray-300'}`}>
                                                {config.label}
                                            </span>
                                            {isActive && (
                                                <div className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: config.color }} />
                                            )}
                                        </div>
                                        <p className="text-[11px] text-gray-400 truncate">{config.description}</p>
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}
        </div>
    );
};

export const TopBar: React.FC<TopBarProps> = ({ title, onToggleSidebar, onAdd, hideAddButton = false }) => {
    const { preferences, setPreferences } = usePreferences();
    const { showToast } = useToast();

    const toggleTheme = () => {
        setPreferences((prev) => ({ ...prev, theme: prev.theme === 'light' ? 'dark' : 'light' }));
    };

    return (
        <header className="glass-panel border-b border-border-color dark:border-white/10 px-3 sm:px-6 py-3 flex items-center justify-between gap-2 sm:gap-3 sticky top-0 z-30 shadow-lg transition-colors duration-300">
            {/* Esquerda: Menu e Título */}
            <div className="flex items-center gap-4 min-w-0 flex-1">
                <button
                    onClick={onToggleSidebar}
                    className="lg:hidden p-2 -ml-2 text-text-secondary dark:text-dark-text-secondary hover:text-text-color dark:hover:text-dark-text-color"
                >
                    <Icon name="menu" />
                </button>
                <h1 className="hidden sm:block text-lg font-bold text-text-color dark:text-dark-text-color transition-colors duration-300 truncate">
                    {title}
                </h1>

                <div className="hidden xl:block h-6 w-px bg-gray-200 dark:bg-gray-700 mx-2" />
                <div className="hidden xl:block">
                    <ModuleSwitcher />
                </div>
            </div>

            {/* Centro: Cronômetro de Licença (Centralizado e Grande) */}
            <div className="hidden lg:flex shrink-0">
                <LicenseCountdown />
            </div>

            {/* Direita: Ferramentas e Usuário */}
            <div className="flex items-center gap-1 sm:gap-2 sm:flex-1 shrink-0 justify-end">
                <div className="xl:hidden">
                    <ModuleSwitcher />
                </div>

                <div className="lg:hidden">
                    <LicenseCountdown />
                </div>

                <a
                    href="/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl border border-blue-500/30 text-blue-500 hover:bg-blue-500/10 transition-all font-bold text-xs"
                    title="Ver Site / Landing Page"
                >
                    <Icon name="visibility" size={16} />
                    <span className="hidden sm:inline">Ver Site</span>
                </a>

                <button
                    onClick={() => {
                        clearSession();
                        window.location.href = '/';
                    }}
                    className="w-10 h-10 rounded-full flex items-center justify-center text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 hover:text-red-600 transition-colors"
                    title="Sair do Sistema"
                >
                    <Icon name="logout" />
                </button>

                <button
                    onClick={toggleTheme}
                    className="w-10 h-10 rounded-full flex items-center justify-center text-text-secondary dark:text-dark-text-secondary hover:bg-secondary dark:hover:bg-dark-secondary transition-colors"
                    title={preferences.theme === 'light' ? 'Modo Escuro' : 'Modo Claro'}
                >
                    <Icon name={preferences.theme === 'light' ? 'dark_mode' : 'light_mode'} />
                </button>

                <NotificationBell />

                {!hideAddButton && (
                    <>
                        <button
                            onClick={onAdd}
                            className="hidden sm:flex bg-primary dark:bg-dark-primary hover:bg-primary-light dark:hover:bg-dark-primary-light text-white px-4 py-2 rounded-lg font-bold items-center gap-2 shadow-md transition-colors"
                        >
                            <Icon name="add" /> <span className="hidden md:inline">Novo</span>
                        </button>
                        <button
                            onClick={onAdd}
                            className="sm:hidden bg-primary dark:bg-dark-primary text-white w-10 h-10 rounded-full flex items-center justify-center shadow-md"
                        >
                            <Icon name="add" />
                        </button>
                    </>
                )}
            </div>
        </header>
    );
};
