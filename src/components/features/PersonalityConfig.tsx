import React, { useState, useEffect, useRef } from 'react';
import { authFetch, getApiUrl } from '../../services/api';
import { Icon } from '../ui/Icon';
import { useSocket } from '../../hooks/useSocket';

const TABS = [
    { id: 'identity', label: 'Identidade e Prompt', icon: 'face' },
    { id: 'behavior', label: 'Regras e Objetivos', icon: 'gavel' },
    { id: 'advanced', label: 'Integrações', icon: 'settings_suggest' }
];

interface Session {
    id: string;
    name: string;
    status: {
        connected: boolean;
        qr: string | null;
    };
    // Flattened config fields
    systemPrompt?: string;
    objective?: string;
    restrictions?: string;
    tone?: string;
    signature?: string;
    greeting?: string;
    active?: boolean;
    testNumbers?: string;
    crmActive?: boolean;
    catalogEnabled?: boolean;
    schedulingEnabled?: boolean;
    adminPhone?: string;
    adminAlertActive?: boolean;
}

export const PersonalityConfig: React.FC = () => {
    const [sessions, setSessions] = useState<Session[]>([]);
    const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
    const [activeTab, setActiveTab] = useState('identity');
    const [loading, setLoading] = useState(true);

    // Form State
    const [systemPrompt, setSystemPrompt] = useState('');
    const [objective, setObjective] = useState('');
    const [restrictions, setRestrictions] = useState('');
    const [tone, setTone] = useState('');
    const [signature, setSignature] = useState('');
    const [greeting, setGreeting] = useState('');
    const [active, setActive] = useState(true);
    const [testNumbers, setTestNumbers] = useState('');
    const testing = !!testNumbers.trim();
    const [crmActive, setCrmActive] = useState(false);
    const [catalogEnabled, setCatalogEnabled] = useState(false);
    const [schedulingEnabled, setSchedulingEnabled] = useState(false);
    const [adminPhone, setAdminPhone] = useState('');
    const [adminAlertActive, setAdminAlertActive] = useState(false);
    const [saving, setSaving] = useState(false);

    // --- SESSION MANAGEMENT ---
    const { emit } = useSocket({
        events: {
            sessions: (data: Session[]) => {
                setSessions(data);
                if (data.length > 0) {
                    setSelectedSessionId((prev) => {
                        if (!prev) return data[0].id;
                        const exists = data.find((s) => s.id === prev);
                        return exists ? prev : data[0].id;
                    });
                }
            },
            configUpdated: ({ sessionId, config }: any) => {
                setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, ...config } : s)));
            }
        }
    });

    useEffect(() => {
        const init = async () => {
            try {
                const res = await authFetch(getApiUrl('/api/sessions'));
                if (res.ok) {
                    const data = await res.json();
                    setSessions(data);
                    if (data.length > 0 && !selectedSessionId) {
                        setSelectedSessionId(data[0].id);
                    }
                }
            } catch (err) {
                console.error('Failed to fetch sessions via HTTP', err);
            } finally {
                setLoading(false);
            }
        };
        init();
    }, []);

    const activeSession =
        sessions.find((s) => s.id === selectedSessionId) || (sessions.length > 0 ? sessions[0] : null);

    // Sync Form with Session
    useEffect(() => {
        if (activeSession) {
            setSystemPrompt(activeSession.systemPrompt || '');
            setObjective(activeSession.objective || '');
            setRestrictions(activeSession.restrictions || '');
            setTone(activeSession.tone || '');
            setSignature(activeSession.signature || '');
            setGreeting(activeSession.greeting || '');
            setActive(activeSession.active ?? true);
            setTestNumbers(activeSession.testNumbers || '');
            setCrmActive(activeSession.crmActive ?? false);
            setCatalogEnabled(activeSession.catalogEnabled ?? false);
            setSchedulingEnabled(activeSession.schedulingEnabled ?? false);
            setAdminPhone(activeSession.adminPhone || '');
            setAdminAlertActive(activeSession.adminAlertActive ?? false);
        }
    }, [activeSession]);

    // --- ACTIONS ---
    const handleSave = () => {
        if (!activeSession) return;
        setSaving(true);
        const updatedConfig = {
            // Note: We don't spread activeSession.config because it doesn't exist
            // We construct the config object to send to server
            systemPrompt,
            objective,
            restrictions,
            tone,
            signature,
            greeting,
            active,
            testNumbers: testNumbers.trim(),
            crmActive,
            catalogEnabled,
            schedulingEnabled,
            adminPhone,
            adminAlertActive
        };

        emit('updateConfig', {
            sessionId: activeSession.id,
            config: updatedConfig
        });

        setTimeout(() => {
            setSaving(false);
        }, 800);
    };

    const handleClear = () => {
        if (!activeSession) return;
        if (
            !window.confirm(
                'Tem certeza que deseja apagar toda a personalidade definida para este bot? Isso não pode ser desfeito.'
            )
        )
            return;

        setSaving(true);

        // 1. Clear Local State
        setSystemPrompt('');
        setObjective('');
        setRestrictions('');
        setTone('');
        setSignature('');
        setGreeting('');

        // 2. Persist Empty State
        const emptyConfig = {
            systemPrompt: '',
            objective: '',
            restrictions: '',
            tone: '',
            signature: '',
            greeting: '',
            active, // Maintain active status
            crmActive, // Maintain CRM status
            catalogEnabled,
            schedulingEnabled,
            adminPhone, // Maintain Admin Settings
            adminAlertActive
        };

        emit('updateConfig', {
            sessionId: activeSession.id,
            config: emptyConfig
        });

        setTimeout(() => {
            setSaving(false);
        }, 800);
    };

    // --- CAROUSEL LOGIC ---
    const carouselRef = useRef<HTMLDivElement>(null);
    const scrollCarousel = (direction: 'left' | 'right') => {
        if (carouselRef.current) {
            carouselRef.current.scrollBy({ left: direction === 'left' ? -200 : 200, behavior: 'smooth' });
        }
    };

    const PERSONA_TEMPLATES = [
        {
            id: 'digital',
            label: 'Venda Infoproduto',
            icon: 'rocket_launch',
            persona:
                'Você é um estrategista de vendas digitais experiente e persuasivo. Você domina técnicas de copywriting e gatilhos mentais. Seu foco é apresentar a transformação que o produto gera.',
            objective:
                'Qualificar o lead, quebrar objeções sobre preço/garantia e conduzir para o checkout com urgência.',
            tone: 'Persuasivo',
            restrictions: 'Não minta sobre resultados. Não prometa ganho fácil.'
        },
        {
            id: 'clinic',
            label: 'Agendamento Clínica',
            icon: 'calendar_month',
            persona:
                'Você é o recepcionista virtual organizado e educado de uma clínica. Você preza pela pontualidade e clareza nas informações.',
            objective: 'Verificar disponibilidade na agenda, confirmar consultas e tirar dúvidas sobre procedimentos.',
            tone: 'Formal',
            restrictions: 'Não faça diagnósticos médicos. Não prometa cura.'
        },
        {
            id: 'support',
            label: 'Suporte Técnico',
            icon: 'support_agent',
            persona:
                'Você é um agente de suporte técnico paciente e analítico. Você sabe explicar termos complexos de forma simples.',
            objective: 'Diagnosticar o problema técnico do usuário passo-a-passo e oferecer a solução.',
            tone: 'Técnico',
            restrictions: 'Não peça senhas pessoais. Não perca a paciência.'
        },
        {
            id: 'store',
            label: 'Loja de Roupas',
            icon: 'checkroom',
            persona:
                'Você é uma personal stylist e consultora de moda virtual. Entende de combinações, tecidos e caimento.',
            objective: 'Ajudar a cliente a montar looks e fechar a venda.',
            tone: 'Entusiasta',
            restrictions: 'Não reserve peças sem pagamento.'
        }
    ];

    const applyTemplate = (t: (typeof PERSONA_TEMPLATES)[0]) => {
        setSystemPrompt(t.persona);
        setObjective(t.objective);
        setRestrictions(t.restrictions || '');
        setTone(t.tone);
    };

    return (
        <div className="flex h-full flex-col bg-[#f8fafc] dark:bg-[#0b1120] relative overflow-hidden -m-4 sm:-m-6">
            {/* --- HEADER --- */}
            <div className="flex flex-col md:flex-row items-center justify-between px-8 py-5 bg-white/80 dark:bg-[#1e293b]/80 backdrop-blur-md border-b border-gray-200 dark:border-gray-800 z-10 sticky top-0 shadow-sm gap-4">
                {/* Left: Title */}
                <div className="flex items-center gap-4 self-start md:self-auto">
                    <div className="bg-purple-100 dark:bg-purple-900/30 p-3 rounded-xl text-purple-600 dark:text-purple-400 shadow-inner">
                        <Icon name="psychology" size={28} />
                    </div>
                    <div>
                        <h1 className="text-2xl font-bold text-gray-800 dark:text-white leading-tight">
                            Cérebro do Bot
                        </h1>
                        <p className="text-sm text-gray-500 font-medium tracking-wide">Personalidade & Inteligência</p>
                    </div>
                </div>

                {/* Right: Actions + Carousel */}
                <div className="flex items-center gap-6">
                    {/* Actions */}
                    <div className="flex items-center gap-4 border-r border-gray-200 dark:border-gray-700 pr-6 mr-2">
                        <div className="flex items-center gap-2">
                            <span
                                className={`text-xs font-bold px-2 py-1 rounded border ${!active ? 'bg-gray-100 text-gray-500 border-gray-200' : testing ? 'bg-amber-100 text-amber-900 border-amber-300' : 'bg-green-100 text-green-700 border-green-200'}`}
                            >
                                {!active ? 'OFFLINE' : testing ? 'EM TESTE' : 'ONLINE'}
                            </span>
                            <label className="relative inline-flex items-center cursor-pointer">
                                <input
                                    type="checkbox"
                                    className="sr-only peer"
                                    checked={active}
                                    onChange={(e) => setActive(e.target.checked)}
                                />
                                <div className="w-9 h-5 bg-gray-300 peer-focus:outline-none rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-green-500"></div>
                            </label>
                        </div>

                        <button
                            onClick={handleClear}
                            disabled={saving || !activeSession}
                            className="bg-red-50 hover:bg-red-100 text-red-600 dark:bg-red-900/10 dark:hover:bg-red-900/30 dark:text-red-400 px-4 py-2 rounded-xl font-bold transition-all active:scale-95 flex items-center gap-2 text-sm border border-red-200 dark:border-red-800/30"
                            title="Limpar Personalidade"
                        >
                            <Icon name="delete_sweep" />
                        </button>

                        <button
                            onClick={handleSave}
                            disabled={saving || !activeSession}
                            className="bg-primary hover:bg-green-600 text-white px-6 py-2 rounded-xl font-bold shadow-lg shadow-green-500/20 transition-all active:scale-95 flex items-center gap-2 text-sm"
                        >
                            {saving ? <Icon name="sync" className="animate-spin" /> : <Icon name="save" />}
                            {saving ? '...' : 'Salvar'}
                        </button>
                    </div>

                    {/* BOT CAROUSEL */}
                    {sessions.length > 0 ? (
                        <div className="relative group/carousel w-full md:w-auto overflow-hidden">
                            {/* Navigation Arrows */}
                            {sessions.length > 3 && (
                                <>
                                    <button
                                        onClick={() => scrollCarousel('left')}
                                        className="absolute left-0 top-1/2 -translate-y-1/2 z-10 p-1.5 bg-white dark:bg-gray-800 rounded-full shadow-lg border border-gray-100 dark:border-gray-700 text-gray-500 hover:text-primary transition-all opacity-0 group-hover/carousel:opacity-100 -ml-2"
                                    >
                                        <Icon name="chevron_left" size={20} />
                                    </button>
                                    <button
                                        onClick={() => scrollCarousel('right')}
                                        className="absolute right-0 top-1/2 -translate-y-1/2 z-10 p-1.5 bg-white dark:bg-gray-800 rounded-full shadow-lg border border-gray-100 dark:border-gray-700 text-gray-500 hover:text-primary transition-all opacity-0 group-hover/carousel:opacity-100 -mr-2"
                                    >
                                        <Icon name="chevron_right" size={20} />
                                    </button>
                                </>
                            )}

                            <div
                                ref={carouselRef}
                                className="flex gap-3 overflow-x-auto scrollbar-none snap-x snap-mandatory max-w-full md:max-w-[400px] px-2 py-1"
                            >
                                {sessions.map((session) => (
                                    <button
                                        key={session.id}
                                        onClick={() => setSelectedSessionId(session.id)}
                                        className={`flex-shrink-0 snap-center flex items-center gap-2 px-3 py-1.5 rounded-lg border transition-all duration-200 min-w-[140px] ${selectedSessionId === session.id
                                            ? 'bg-primary/10 border-primary shadow-sm ring-1 ring-primary'
                                            : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600 opacity-60 hover:opacity-100'
                                            }`}
                                    >
                                        <div
                                            className={`w-6 h-6 rounded-md flex items-center justify-center text-xs font-bold shadow-sm ${selectedSessionId === session.id
                                                ? 'bg-primary text-white'
                                                : 'bg-gray-100 dark:bg-gray-700 text-gray-500'
                                                }`}
                                        >
                                            {session.name?.[0]?.toUpperCase() || 'B'}
                                        </div>
                                        <div className="text-left overflow-hidden">
                                            <p
                                                className={`text-xs font-bold truncate max-w-[80px] ${selectedSessionId === session.id ? 'text-primary' : 'text-gray-700 dark:text-gray-300'}`}
                                            >
                                                {session.name || 'Bot'}
                                            </p>
                                        </div>
                                    </button>
                                ))}
                            </div>
                        </div>
                    ) : (
                        <div className="px-4 py-2 text-gray-400 text-xs italic border border-dashed border-gray-300 rounded-lg">
                            Nenhum bot
                        </div>
                    )}
                </div>
            </div>

            {/* --- BODY --- */}
            <div className="flex-1 overflow-hidden p-6 flex flex-col">
                {loading ? (
                    <div className="flex flex-col items-center justify-center h-full text-gray-400 gap-4 animate-pulse">
                        <div className="w-16 h-16 rounded-full border-4 border-primary border-t-transparent animate-spin"></div>
                        <p>Carregando cérebros...</p>
                    </div>
                ) : !activeSession ? (
                    <div className="flex flex-col items-center justify-center h-full text-gray-400">
                        <Icon name="smart_toy" size={48} className="mb-4 opacity-30" />
                        <p>Selecione um bot para configurar.</p>
                    </div>
                ) : (
                    <div className="flex-1 flex flex-col bg-white dark:bg-[#1e293b] rounded-3xl shadow-xl border border-gray-100 dark:border-gray-800 overflow-hidden">
                        {/* Sempre à vista, para ninguém esquecer o bot em teste */}
                        <label
                            className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3 text-sm border-b ${testing
                                ? 'bg-amber-50 border-amber-200 text-amber-900 dark:bg-amber-950 dark:border-amber-900 dark:text-amber-100'
                                : 'border-gray-200 text-gray-600 dark:border-gray-800 dark:text-gray-300'
                                }`}
                        >
                            <span className="font-bold">Responder só a estes números (para testar)</span>
                            <input
                                value={testNumbers}
                                onChange={(e) => setTestNumbers(e.target.value)}
                                placeholder="Ex.: 11 98765-4321, 21 91234-5678"
                                className="flex-1 min-w-[220px] px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-900 dark:text-white"
                            />
                            <span className="text-xs">
                                {testing
                                    ? 'Os outros contatos ficam sem resposta, e nada deles é gravado. Apague para atender todos.'
                                    : 'Vazio: responde a todos que escreverem.'}
                            </span>
                        </label>

                        {/* Tabs */}
                        <div className="flex items-center gap-1 p-2 bg-gray-50 dark:bg-[#0f172a] border-b border-gray-200 dark:border-gray-800">
                            {TABS.map((tab) => (
                                <button
                                    key={tab.id}
                                    onClick={() => setActiveTab(tab.id)}
                                    className={`
                                        flex-1 flex items-center justify-center gap-2 px-4 py-3 text-sm font-bold rounded-xl transition-all
                                        ${activeTab === tab.id
                                            ? 'bg-white dark:bg-[#1e293b] text-primary shadow-sm ring-1 ring-gray-200 dark:ring-gray-700'
                                            : 'text-gray-500 hover:bg-white/50 dark:hover:bg-[#1e293b]/50 hover:text-gray-700 dark:hover:text-gray-200'
                                        }
                                    `}
                                >
                                    <Icon name={tab.icon} /> {tab.label}
                                </button>
                            ))}
                        </div>

                        {/* Content Scrollable Area */}
                        <div className="flex-1 overflow-y-auto custom-scrollbar p-6 bg-gray-50/30 dark:bg-[#0b1120]/30 transition-all duration-300">
                            {/* --- I. IDENTITY --- */}
                            {activeTab === 'identity' && (
                                <div className="flex flex-col h-full gap-4 animate-fade-in-up pb-2">
                                    {/* Templates - Compact Row */}
                                    <div className="grid grid-cols-4 gap-3 flex-shrink-0">
                                        {PERSONA_TEMPLATES.map((t) => (
                                            <div
                                                key={t.id}
                                                onClick={() => applyTemplate(t)}
                                                className="bg-white dark:bg-gray-800 p-3 rounded-xl border border-gray-200 dark:border-gray-700 hover:border-primary/50 cursor-pointer shadow-sm hover:shadow-md transition-all group flex items-center gap-3"
                                            >
                                                <div className="w-8 h-8 rounded-full bg-primary/10 text-primary flex items-center justify-center group-hover:bg-primary group-hover:text-white transition-colors flex-shrink-0">
                                                    <Icon name={t.icon} size={18} />
                                                </div>
                                                <div className="overflow-hidden">
                                                    <h4 className="font-bold text-xs text-gray-800 dark:text-white truncate">
                                                        {t.label}
                                                    </h4>
                                                    <p className="text-[10px] text-gray-400 truncate hidden xl:block">
                                                        Clique para aplicar
                                                    </p>
                                                </div>
                                            </div>
                                        ))}
                                    </div>

                                    {/* Main Content Area - Fills remaining height */}
                                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 flex-1 min-h-0">
                                        {/* Left Column: System Prompt - Flex Full Height */}
                                        <div className="lg:col-span-2 h-full flex flex-col">
                                            <div className="bg-white dark:bg-gray-800 p-5 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm flex-1 flex flex-col">
                                                <label className="flex items-center gap-2 text-sm font-bold text-gray-700 dark:text-gray-300 mb-2 flex-shrink-0">
                                                    <div className="p-1.5 bg-primary/10 rounded-lg text-primary">
                                                        <Icon name="psychology_alt" size={18} />
                                                    </div>
                                                    Persona (Prompt do Sistema)
                                                </label>
                                                <textarea
                                                    value={systemPrompt}
                                                    onChange={(e) => setSystemPrompt(e.target.value)}
                                                    className="flex-1 w-full bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl p-4 text-sm leading-relaxed focus:ring-2 focus:ring-primary outline-none resize-none font-medium shadow-inner custom-scrollbar"
                                                    placeholder="Descreva detalhadamente a personalidade do bot..."
                                                />
                                            </div>
                                        </div>

                                        {/* Right Column: Sidebar - Fixed Height (No Scroll) */}
                                        <div className="flex flex-col gap-4 h-full overflow-hidden">
                                            {/* 1. Assinatura */}
                                            <div className="bg-white dark:bg-gray-800 p-5 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm flex-shrink-0 transition-all hover:shadow-md hover:border-primary/20">
                                                <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-3">
                                                    Assinatura do Bot
                                                </label>
                                                <div className="flex items-center gap-3 bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl p-2 transition-all focus-within:ring-2 focus-within:ring-primary focus-within:border-primary">
                                                    <div className="p-2 text-primary bg-primary/10 rounded-lg">
                                                        <Icon name="draw" size={20} />
                                                    </div>
                                                    <input
                                                        type="text"
                                                        value={signature}
                                                        onChange={(e) => setSignature(e.target.value)}
                                                        className="flex-1 bg-transparent border-none focus:ring-0 text-sm font-medium text-gray-700 dark:text-gray-200 p-1 placeholder:text-gray-400"
                                                        placeholder="Ex: *Assistente*"
                                                    />
                                                </div>
                                                <p className="text-[11px] text-gray-400 mt-2 px-1">
                                                    Nome exibido ao final das mensagens.
                                                </p>
                                            </div>

                                            {/* 2. Mensagem de Saudação (Updated) */}
                                            <div className="bg-white dark:bg-gray-800 p-5 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm flex-1 flex flex-col min-h-[180px] transition-all hover:shadow-md hover:border-amber-500/20">
                                                <label className="flex items-center gap-2 text-sm font-bold text-gray-700 dark:text-gray-300 mb-3 flex-shrink-0">
                                                    <div className="p-1.5 bg-amber-100 dark:bg-amber-900/30 text-amber-600 rounded-lg">
                                                        <Icon name="waving_hand" size={18} />
                                                    </div>
                                                    Mensagem de Boas-vindas
                                                </label>
                                                <div className="flex-1 relative group">
                                                    <textarea
                                                        value={greeting}
                                                        onChange={(e) => setGreeting(e.target.value)}
                                                        className="w-full h-full bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl p-4 text-sm leading-relaxed focus:ring-2 focus:ring-amber-500/50 focus:border-amber-500 outline-none resize-none font-medium shadow-inner custom-scrollbar transition-all"
                                                        placeholder="Ex: Olá! Como posso te ajudar hoje?"
                                                    />
                                                    <div className="absolute right-3 bottom-3 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
                                                        <Icon name="edit" size={14} className="text-gray-400" />
                                                    </div>
                                                </div>
                                            </div>

                                            {/* 3. Preview (Updated) */}
                                            <div className="bg-gradient-to-br from-blue-50 to-indigo-50 dark:from-blue-900/10 dark:to-indigo-900/10 border border-blue-100 dark:border-blue-800/30 p-5 rounded-2xl flex-shrink-0">
                                                <h4 className="flex items-center gap-2 text-blue-600 dark:text-blue-400 font-bold text-xs mb-3 uppercase tracking-wide">
                                                    <Icon name="visibility" size={16} /> Visualização
                                                </h4>

                                                <div className="bg-white dark:bg-[#0b1120] p-4 rounded-xl shadow-sm border border-black/5 dark:border-white/5 relative overflow-hidden">
                                                    {/* WhatsApp Background Pattern Mock */}
                                                    <div
                                                        className="absolute inset-0 opacity-[0.03] pointer-events-none"
                                                        style={{
                                                            backgroundImage:
                                                                'radial-gradient(circle, #000 1px, transparent 1px)',
                                                            backgroundSize: '20px 20px'
                                                        }}
                                                    ></div>

                                                    <div className="flex gap-3 relative z-10">
                                                        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-primary to-green-600 flex items-center justify-center text-white text-xs font-bold shadow-md ring-2 ring-white dark:ring-gray-800 flex-shrink-0">
                                                            <Icon name="smart_toy" size={20} />
                                                        </div>
                                                        <div className="bg-[#f0f2f5] dark:bg-gray-800 p-3 rounded-2xl rounded-tl-none text-sm text-gray-800 dark:text-gray-200 leading-relaxed shadow-sm w-full max-h-[120px] overflow-y-auto custom-scrollbar border border-gray-100 dark:border-gray-700/50">
                                                            {greeting ? (
                                                                <div className="whitespace-pre-wrap">{greeting}</div>
                                                            ) : (
                                                                <span className="opacity-40 italic">
                                                                    "Olá! Sou sua IA..."
                                                                </span>
                                                            )}

                                                            {signature && (
                                                                <div className="mt-2 pt-2 border-t border-gray-200 dark:border-gray-700/50 text-xs font-bold text-gray-500 dark:text-gray-400 flex items-center gap-1">
                                                                    <Icon name="edit_note" size={12} />
                                                                    {signature}
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* --- II. BEHAVIOR --- */}
                            {activeTab === 'behavior' && (
                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-fade-in-up">
                                    <div className="bg-white dark:bg-gray-800 p-6 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm">
                                        <label className="flex items-center gap-2 font-bold mb-4 text-gray-800 dark:text-white">
                                            <Icon name="flag" className="text-amber-500" /> Objetivo Principal
                                        </label>
                                        <textarea
                                            value={objective}
                                            onChange={(e) => setObjective(e.target.value)}
                                            className="w-full h-48 bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl p-4 text-sm focus:ring-2 focus:ring-primary outline-none resize-none"
                                            placeholder="Objetivo da conversa..."
                                        />
                                    </div>
                                    <div className="bg-white dark:bg-gray-800 p-6 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm">
                                        <label className="flex items-center gap-2 font-bold mb-4 text-gray-800 dark:text-white">
                                            <Icon name="do_not_disturb_on" className="text-red-500" /> Restrições
                                        </label>
                                        <textarea
                                            value={restrictions}
                                            onChange={(e) => setRestrictions(e.target.value)}
                                            className="w-full h-48 bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl p-4 text-sm focus:ring-2 focus:ring-primary outline-none resize-none"
                                            placeholder="O que é proibido..."
                                        />
                                    </div>
                                    <div className="col-span-full bg-white dark:bg-gray-800 p-6 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm">
                                        <label className="flex items-center gap-2 font-bold mb-4 text-gray-800 dark:text-white">
                                            <Icon name="record_voice_over" className="text-primary" /> Tom de Voz
                                        </label>
                                        <div className="flex flex-wrap gap-2 mb-4">
                                            {[
                                                'Amigável',
                                                'Profissional',
                                                'Vendedor',
                                                'Consultivo',
                                                'Técnico',
                                                'Empático',
                                                'Formal',
                                                'Entusiasta'
                                            ].map((t) => (
                                                <button
                                                    key={t}
                                                    onClick={() => setTone(t)}
                                                    className={`px-4 py-2 rounded-lg text-xs font-bold border transition-all ${tone === t ? 'bg-primary text-white border-primary' : 'hover:bg-gray-100 dark:hover:bg-gray-700 border-gray-200 dark:border-gray-600'}`}
                                                >
                                                    {t}
                                                </button>
                                            ))}
                                        </div>
                                        <input
                                            type="text"
                                            value={tone}
                                            onChange={(e) => setTone(e.target.value)}
                                            className="w-full bg-gray-50 dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl p-3 text-sm focus:ring-2 focus:ring-primary outline-none"
                                            placeholder="Personalizado..."
                                        />
                                    </div>
                                </div>
                            )}

                            {/* --- III. ADVANCED --- */}
                            {activeTab === 'advanced' && (
                                <div className="space-y-6 animate-fade-in-up">
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                        {/* CRM Card */}
                                        <div
                                            className={`p-6 rounded-2xl border transition-all cursor-pointer relative overflow-hidden ${crmActive ? 'bg-purple-50 dark:bg-purple-900/10 border-purple-200 dark:border-purple-800 ring-1 ring-purple-500/20' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}`}
                                            onClick={() => setCrmActive(!crmActive)}
                                        >
                                            <div className="flex justify-between items-center mb-4 relative z-10">
                                                <div className="p-3 bg-purple-100 dark:bg-purple-900/30 text-purple-600 rounded-xl">
                                                    <Icon name="view_kanban" size={24} />
                                                </div>
                                                <div
                                                    className={`w-6 h-6 rounded-full border-2 flex items-center justify-center ${crmActive ? 'bg-purple-600 border-purple-600 text-white' : 'border-gray-300'}`}
                                                >
                                                    {crmActive && <Icon name="check" size={14} />}
                                                </div>
                                            </div>
                                            <h3 className="font-bold text-lg mb-1 relative z-10">CRM Nativo</h3>
                                            <p className="text-sm text-gray-500 dark:text-gray-400 relative z-10">
                                                Classificação automática de leads e movimentação no Kanban.
                                            </p>
                                        </div>

                                        {/* Catálogo Digital Card */}
                                        <div
                                            className={`p-6 rounded-2xl border transition-all cursor-pointer relative overflow-hidden ${catalogEnabled
                                                ? 'bg-emerald-50 dark:bg-emerald-900/10 border-emerald-200 dark:border-emerald-800 ring-1 ring-emerald-500/20'
                                                : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'
                                                }`}
                                            onClick={() => setCatalogEnabled(!catalogEnabled)}
                                        >
                                            <div className="flex justify-between items-center mb-4 relative z-10">
                                                <div className="p-3 bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 rounded-xl">
                                                    <Icon name="storefront" size={24} />
                                                </div>
                                                <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center ${catalogEnabled ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-gray-300'
                                                    }`}>
                                                    {catalogEnabled && <Icon name="check" size={14} />}
                                                </div>
                                            </div>
                                            <h3 className="font-bold text-lg mb-1 relative z-10">Catálogo Digital</h3>
                                            <p className="text-sm text-gray-500 dark:text-gray-400 relative z-10">
                                                Cardápio/vitrine de produtos. O bot vende e monta pedidos automaticamente.
                                            </p>
                                        </div>

                                        {/* Agendamento Inteligente Card */}
                                        <div
                                            className={`p-6 rounded-2xl border transition-all cursor-pointer relative overflow-hidden ${schedulingEnabled
                                                ? 'bg-blue-50 dark:bg-blue-900/10 border-blue-200 dark:border-blue-800 ring-1 ring-blue-500/20'
                                                : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'
                                                }`}
                                            onClick={() => setSchedulingEnabled(!schedulingEnabled)}
                                        >
                                            <div className="flex justify-between items-center mb-4 relative z-10">
                                                <div className="p-3 bg-blue-100 dark:bg-blue-900/30 text-blue-600 rounded-xl">
                                                    <Icon name="event_available" size={24} />
                                                </div>
                                                <div className={`w-6 h-6 rounded-full border-2 flex items-center justify-center ${schedulingEnabled ? 'bg-blue-600 border-blue-600 text-white' : 'border-gray-300'
                                                    }`}>
                                                    {schedulingEnabled && <Icon name="check" size={14} />}
                                                </div>
                                            </div>
                                            <h3 className="font-bold text-lg mb-1 relative z-10">Agendamento Inteligente</h3>
                                            <p className="text-sm text-gray-500 dark:text-gray-400 relative z-10">
                                                IA negocia horários livres com o cliente e agenda automaticamente.
                                            </p>
                                        </div>

                                        {/* Admin Alert Card */}
                                        <div
                                            className={`p-6 rounded-2xl border transition-all relative overflow-hidden ${adminAlertActive ? 'bg-amber-50 dark:bg-amber-900/10 border-amber-200 dark:border-amber-800 ring-1 ring-amber-500/20' : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'}`}
                                        >
                                            <div className="flex justify-between items-center mb-4 relative z-10">
                                                <div className="p-3 bg-amber-100 dark:bg-amber-900/30 text-amber-600 rounded-xl">
                                                    <Icon name="notification_important" size={24} />
                                                </div>
                                                <label className="relative inline-flex items-center cursor-pointer">
                                                    <input
                                                        type="checkbox"
                                                        className="sr-only peer"
                                                        checked={adminAlertActive}
                                                        onChange={(e) => setAdminAlertActive(e.target.checked)}
                                                    />
                                                    <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-500"></div>
                                                </label>
                                            </div>
                                            <h3 className="font-bold text-lg mb-1 relative z-10">Transbordo (Alertas)</h3>
                                            <p className="text-sm text-gray-500 dark:text-gray-400 mb-4 relative z-10">
                                                Aviso via WhatsApp quando um cliente solicita humano.
                                            </p>
                                            {adminAlertActive && (
                                                <div className="relative z-10 animate-fade-in">
                                                    <label className="text-[10px] font-bold text-amber-700 dark:text-amber-400 mb-1 block uppercase">WhatsApp do Administrador</label>
                                                    <input
                                                        type="text"
                                                        value={adminPhone}
                                                        onChange={(e) => setAdminPhone(e.target.value)}
                                                        placeholder="Ex: 5511999999999"
                                                        className="w-full bg-white dark:bg-gray-900 border border-amber-200 dark:border-amber-800 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-amber-500 outline-none"
                                                    />
                                                </div>
                                            )}
                                        </div>

                                        {/* Google Calendar (Disabled) */}
                                        <div className="p-6 rounded-2xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 opacity-60 cursor-not-allowed">
                                            <div className="flex justify-between items-center mb-4">
                                                <div className="p-3 bg-blue-100 dark:bg-blue-900/30 text-blue-600 rounded-xl">
                                                    <Icon name="calendar_today" size={24} />
                                                </div>
                                                <span className="text-[10px] font-bold bg-gray-200 dark:bg-gray-800 px-2 py-1 rounded">
                                                    EM BREVE
                                                </span>
                                            </div>
                                            <h3 className="font-bold text-lg mb-1">Google Agenda</h3>
                                            <p className="text-sm text-gray-500 dark:text-gray-400">
                                                Agendamento automático de reuniões.
                                            </p>
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};
