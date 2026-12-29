import React, { useState, useEffect } from 'react';
import { Icon } from '../ui/Icon';
import { usePreferences } from '../../hooks/usePreferences';
import { MODULE_CONFIGS, ActivityModule } from '../../utils/modules';

const ONBOARDING_KEY = 'multibotai_onboarding_complete';

interface StepProps {
    onNext: () => void;
    onBack?: () => void;
    onSkip: () => void;
}

const WelcomeStep: React.FC<StepProps> = ({ onNext, onSkip }) => (
    <div className="text-center flex flex-col items-center gap-6 py-4">
        <div className="w-24 h-24 rounded-3xl bg-gradient-to-br from-primary to-indigo-600 flex items-center justify-center shadow-2xl shadow-primary/30 animate-bounce-slow">
            <Icon name="smart_toy" size={48} className="text-white" />
        </div>
        <div>
            <h2 className="text-3xl font-black text-gray-800 dark:text-white mb-2">
                Bem-vindo ao <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary to-indigo-500">MultBot AI</span>
            </h2>
            <p className="text-gray-500 dark:text-gray-400 text-base max-w-md mx-auto leading-relaxed">
                Seu sistema inteligente de automação WhatsApp, gestão de leads e muito mais. Vamos configurar tudo em poucos passos!
            </p>
        </div>
        <div className="flex items-center gap-4 mt-4">
            <button onClick={onNext} className="px-8 py-3 bg-gradient-to-r from-primary to-indigo-500 text-white font-bold rounded-2xl shadow-lg shadow-primary/25 hover:shadow-xl hover:-translate-y-0.5 transition-all">
                Começar <Icon name="arrow_forward" size={16} className="ml-1 inline" />
            </button>
            <button onClick={onSkip} className="text-sm text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors">
                Pular tour
            </button>
        </div>
    </div>
);

const ModuleStep: React.FC<StepProps & { onSelectModule: (m: ActivityModule) => void; selectedModule: ActivityModule }> = ({ onNext, onBack, selectedModule, onSelectModule }) => (
    <div className="flex flex-col gap-6">
        <div className="text-center">
            <h2 className="text-2xl font-black text-gray-800 dark:text-white mb-2">Escolha seu Módulo</h2>
            <p className="text-sm text-gray-500">Cada módulo mostra apenas as ferramentas relevantes. Você pode trocar a qualquer momento.</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {Object.entries(MODULE_CONFIGS).map(([key, config]) => {
                const isActive = selectedModule === key;
                return (
                    <button
                        key={key}
                        onClick={() => onSelectModule(key as ActivityModule)}
                        className={`p-5 rounded-2xl text-left transition-all border-2 ${isActive
                                ? 'border-current shadow-lg scale-[1.02]'
                                : 'border-transparent bg-gray-50 dark:bg-gray-800/50 hover:bg-gray-100 dark:hover:bg-gray-800'
                            }`}
                        style={isActive ? { borderColor: config.color, backgroundColor: config.color + '08' } : {}}
                    >
                        <div className="flex items-center gap-3 mb-2">
                            <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ backgroundColor: config.color + '18', color: config.color }}>
                                <Icon name={config.icon} size={22} />
                            </div>
                            <span className="font-bold text-gray-800 dark:text-white">{config.label}</span>
                            {isActive && <Icon name="check_circle" size={20} style={{ color: config.color }} className="ml-auto" />}
                        </div>
                        <p className="text-xs text-gray-500 pl-[52px] leading-relaxed">{config.description}</p>
                    </button>
                );
            })}
        </div>
        <div className="flex justify-between mt-2">
            <button onClick={onBack} className="flex items-center gap-1 text-sm text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors">
                <Icon name="arrow_back" size={14} /> Voltar
            </button>
            <button onClick={onNext} className="px-6 py-2.5 bg-gradient-to-r from-primary to-indigo-500 text-white font-bold rounded-xl shadow-lg shadow-primary/20 hover:shadow-xl transition-all">
                Continuar <Icon name="arrow_forward" size={14} className="ml-1 inline" />
            </button>
        </div>
    </div>
);

const TipsStep: React.FC<StepProps> = ({ onBack, onSkip }) => {
    const tips = [
        { icon: 'keyboard_command_key', title: 'Ctrl + K', desc: 'Abra o Command Palette para navegar rápido' },
        { icon: 'notifications', title: 'Central de Notificações', desc: 'Acompanhe novos leads, pedidos e mensagens em tempo real' },
        { icon: 'analytics', title: 'Relatórios', desc: 'Veja métricas de performance e exporte dados' },
        { icon: 'swap_horiz', title: 'Troque de Módulo', desc: 'Use o seletor no cabeçalho para mudar o contexto' }
    ];

    return (
        <div className="flex flex-col gap-6">
            <div className="text-center">
                <h2 className="text-2xl font-black text-gray-800 dark:text-white mb-2">Dicas Rápidas</h2>
                <p className="text-sm text-gray-500">Recursos poderosos que vão facilitar seu dia-a-dia</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {tips.map((tip, i) => (
                    <div key={i} className="flex items-start gap-3 p-4 rounded-2xl bg-gray-50 dark:bg-gray-800/50 border border-gray-100 dark:border-gray-800">
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-primary/10 to-indigo-500/10 flex items-center justify-center text-primary flex-shrink-0">
                            <Icon name={tip.icon} size={20} />
                        </div>
                        <div>
                            <p className="font-bold text-sm text-gray-800 dark:text-white">{tip.title}</p>
                            <p className="text-xs text-gray-500 mt-0.5">{tip.desc}</p>
                        </div>
                    </div>
                ))}
            </div>
            <div className="flex justify-between mt-2">
                <button onClick={onBack} className="flex items-center gap-1 text-sm text-gray-400 hover:text-gray-600 dark:hover:text-gray-300 transition-colors">
                    <Icon name="arrow_back" size={14} /> Voltar
                </button>
                <button onClick={onSkip} className="px-8 py-3 bg-gradient-to-r from-emerald-400 to-green-500 text-white font-bold rounded-2xl shadow-lg shadow-emerald-500/25 hover:shadow-xl hover:-translate-y-0.5 transition-all">
                    <Icon name="rocket_launch" size={16} className="mr-1 inline" /> Começar a usar!
                </button>
            </div>
        </div>
    );
};

export const OnboardingWizard: React.FC = () => {
    const [isVisible, setIsVisible] = useState(false);
    const [step, setStep] = useState(0);
    const { preferences, setPreferences } = usePreferences();
    const [selectedModule, setSelectedModule] = useState<ActivityModule>(
        ((preferences as any).activeModule || 'default') as ActivityModule
    );

    useEffect(() => {
        const done = localStorage.getItem(ONBOARDING_KEY);
        if (!done) {
            setIsVisible(true);
        }
    }, []);

    const complete = () => {
        // Apply selected module
        setPreferences((prev: any) => ({ ...prev, activeModule: selectedModule }));
        localStorage.setItem(ONBOARDING_KEY, 'true');
        setIsVisible(false);
    };

    if (!isVisible) return null;

    const totalSteps = 3;
    const next = () => setStep(s => Math.min(s + 1, totalSteps - 1));
    const back = () => setStep(s => Math.max(s - 1, 0));

    return (
        <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4">
            {/* Backdrop */}
            <div className="absolute inset-0 bg-gradient-to-br from-black/60 via-black/40 to-primary/10 backdrop-blur-xl" />

            {/* Modal */}
            <div className="relative w-full max-w-lg bg-white/95 dark:bg-[#0f172a]/95 backdrop-blur-2xl rounded-3xl shadow-2xl border border-white/20 dark:border-gray-700/50 p-8 overflow-hidden animate-in zoom-in-95 duration-300">
                {/* Decorative Blobs */}
                <div className="absolute -top-20 -right-20 w-52 h-52 bg-primary/15 rounded-full blur-3xl pointer-events-none" />
                <div className="absolute -bottom-20 -left-20 w-52 h-52 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />

                {/* Progress Dots */}
                <div className="flex items-center justify-center gap-2 mb-8">
                    {Array.from({ length: totalSteps }).map((_, i) => (
                        <div
                            key={i}
                            className={`h-1.5 rounded-full transition-all duration-300 ${i === step ? 'w-8 bg-gradient-to-r from-primary to-indigo-500' : i < step ? 'w-4 bg-primary/40' : 'w-4 bg-gray-200 dark:bg-gray-700'
                                }`}
                        />
                    ))}
                </div>

                {/* Steps */}
                {step === 0 && <WelcomeStep onNext={next} onSkip={complete} />}
                {step === 1 && <ModuleStep onNext={next} onBack={back} onSkip={complete} selectedModule={selectedModule} onSelectModule={setSelectedModule} />}
                {step === 2 && <TipsStep onNext={next} onBack={back} onSkip={complete} />}
            </div>
        </div>
    );
};
