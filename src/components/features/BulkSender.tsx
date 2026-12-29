import React, { useState, useEffect, useCallback } from 'react';
import { authFetch, getApiUrl, readError } from '../../services/api';
import { useSocket } from '../../hooks/useSocket';
import { Icon } from '../ui/Icon';

/** Só DDD + número (10 ou 11 dígitos) recebe o 55; os demais já trazem o código do país. */
const withCountryCode = (digits: string) =>
    digits.length < 10 ? null : digits.length <= 11 ? `55${digits}` : digits;

// --- TYPES ---

interface SessionStatus {
    connected: boolean;
    qr: string | null;
}

interface Session {
    id: string;
    name: string;
    status: SessionStatus;
    // Add other fields as necessary from BotConfig if needed, but these are the minimum for selection
}

interface CampaignStats {
    total: number;
    sent: number;
    failed: number;
    pending: number;
}

interface Campaign {
    id: string;
    status: 'running' | 'paused' | 'completed' | 'stopped' | 'scheduled';
    stats: CampaignStats;
    currentIndex: number;
    messageConfig: any;
    options: any;
    scheduledAt?: string;
    waiting?: { until: number; reason: string } | null;
}

export type SequenceStep = {
    id: string;
    type: 'text' | 'audio' | 'image' | 'video' | 'delay';
    content?: string;
    mediaUrl?: string;
    ptt?: boolean;
    ms?: number;
    caption?: string; 
};

// --- COMPONENTS ---

const SessionSelectionScreen = ({ sessions, onSelect }: { sessions: Session[]; onSelect: (s: Session) => void }) => {
    return (
        <div className="flex flex-col h-full bg-[#f8fafc] dark:bg-[#0b1120] relative overflow-hidden">
            {/* Background Elements */}
            <div className="absolute top-0 left-0 w-full h-96 bg-gradient-to-b from-primary/5 to-transparent pointer-events-none" />
            <div className="absolute -top-20 -right-20 w-96 h-96 bg-purple-500/10 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute top-40 -left-20 w-72 h-72 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />

            <div className="flex-1 flex flex-col items-center justify-center p-8 relative z-10 overflow-y-auto custom-scrollbar">
                <div className="max-w-6xl w-full">
                    {/* Header */}
                    <div className="text-center mb-6 animate-fade-in-down">
                        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white dark:bg-[#1e293b] text-primary text-xs font-bold tracking-widest uppercase mb-4 shadow-sm border border-primary/20">
                            <Icon name="rocket_launch" size={14} />
                            Enterprise Edition
                        </div>
                        <h1 className="text-2xl md:text-4xl font-black text-gray-900 dark:text-white mb-3 tracking-tight leading-tight">
                            Central de{' '}
                            <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary to-purple-600">
                                Disparo
                            </span>
                        </h1>
                        <p className="text-sm text-gray-500 dark:text-gray-400 max-w-xl mx-auto leading-relaxed">
                            Selecione uma conta conectada para acessar o painel de controle.
                        </p>
                    </div>

                    {/* Sessions Grid */}
                    {sessions.length === 0 ? (
                        // Empty State
                        <div className="max-w-lg mx-auto bg-white/80 dark:bg-[#1e293b]/80 backdrop-blur-xl rounded-[2rem] p-12 text-center border-2 border-dashed border-gray-200 dark:border-gray-700 hover:border-primary/50 transition-colors animate-fade-in-up">
                            <div className="w-24 h-24 bg-gray-50 dark:bg-gray-800 rounded-full flex items-center justify-center mx-auto mb-8 shadow-inner">
                                <Icon name="link_off" size={48} className="text-gray-400" />
                            </div>
                            <h3 className="text-2xl font-bold text-gray-900 dark:text-white mb-3">
                                Nenhuma conta conectada
                            </h3>
                            <p className="text-gray-500 mb-8 leading-relaxed">
                                Para iniciar uma campanha, você precisa conectar um número de WhatsApp na aba
                                "Conexões".
                            </p>
                            <div className="mt-8 p-4 bg-yellow-50 dark:bg-yellow-900/10 rounded-xl text-sm text-yellow-700 dark:text-yellow-400 border border-yellow-200 dark:border-yellow-800/30">
                                <p className="font-bold flex items-center justify-center gap-2">
                                    <Icon name="info" size={16} /> Dica do Sistema
                                </p>
                                <p className="mt-1">Vá até o menu <strong>Conexões</strong> e escaneie o QR Code.</p>
                            </div>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 animate-fade-in-up">
                            {sessions.map((session, index) => (
                                <button
                                    key={session.id}
                                    onClick={() => onSelect(session)}
                                    disabled={!session.status.connected}
                                    style={{ animationDelay: `${index * 100}ms` }}
                                    className={`group relative p-1 rounded-[2rem] text-left transition-all duration-300 hover:-translate-y-2 focus:outline-none ${session.status.connected
                                        ? 'hover:shadow-2xl hover:shadow-primary/20 cursor-pointer'
                                        : 'opacity-60 cursor-not-allowed contrast-75'
                                        }`}
                                >
                                    {/* Gradient Border Effect */}
                                    <div
                                        className={`absolute inset-0 rounded-[2rem] opacity-0 group-hover:opacity-100 transition-opacity duration-500 bg-gradient-to-br from-primary via-purple-500 to-blue-500 ${session.status.connected ? '' : 'hidden'}`}
                                    />

                                    <div className="relative h-full bg-white dark:bg-[#1e293b] rounded-[1.8rem] p-5 border border-gray-100 dark:border-gray-700/50 group-hover:border-transparent transition-all overflow-hidden">
                                        {/* Bg Pattern */}
                                        <div className="absolute top-0 right-0 p-8 opacity-[0.02] transform translate-x-1/3 -translate-y-1/3 transition-transform group-hover:scale-150 duration-700">
                                            <Icon name="rocket_launch" size={200} />
                                        </div>

                                        <div className="flex justify-between items-start mb-4 relative z-10">
                                            <div
                                                className={`w-12 h-12 rounded-xl flex items-center justify-center text-xl font-bold shadow-lg transition-transform group-hover:scale-110 duration-300 ${session.status.connected
                                                    ? 'bg-gradient-to-br from-primary to-blue-600 text-white shadow-primary/30'
                                                    : 'bg-gray-100 dark:bg-gray-800 text-gray-400'
                                                    }`}
                                            >
                                                {session.name?.[0]?.toUpperCase() || 'B'}
                                            </div>
                                            <div
                                                className={`px-4 py-1.5 rounded-full text-xs font-bold flex items-center gap-2 border backdrop-blur-md ${session.status.connected
                                                    ? 'bg-green-500/10 text-green-600 dark:text-green-400 border-green-500/20'
                                                    : 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20'
                                                    }`}
                                            >
                                                <div
                                                    className={`w-2 h-2 rounded-full ${session.status.connected ? 'bg-green-500 animate-pulse' : 'bg-red-500'}`}
                                                />
                                                {session.status.connected ? 'ONLINE' : 'OFFLINE'}
                                            </div>
                                        </div>

                                        <div className="relative z-10">
                                            <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-1 group-hover:text-primary transition-colors truncate">
                                                {session.name || 'Bot Sem Nome'}
                                            </h3>
                                            <p className="text-xs text-gray-400 font-mono mb-4 truncate flex items-center gap-1">
                                                <Icon name="fingerprint" size={12} /> {session.id}
                                            </p>

                                            <div className="flex items-center justify-between border-t border-gray-100 dark:border-gray-800 pt-6">
                                                <div className="text-xs font-bold text-gray-400 uppercase tracking-widest group-hover:text-primary transition-colors">
                                                    ACESSAR PAINEL
                                                </div>
                                                <div className="w-10 h-10 rounded-full bg-gray-50 dark:bg-gray-800 group-hover:bg-primary group-hover:text-white flex items-center justify-center transition-all shadow-sm group-hover:shadow-md transform group-hover:rotate-45">
                                                    <Icon name="arrow_upward" size={18} />
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

const ImmersiveLayout = ({
    children,
    title,
    onBack
}: {
    children: React.ReactNode;
    title: string;
    onBack?: () => void;
}) => (
    <div className="flex flex-col h-full bg-[#f8fafc] dark:bg-[#0b1120] relative overflow-hidden -m-4 sm:-m-6">
        {/* Header Clean & Minimal */}
        <div className="flex items-center justify-between px-8 py-5 bg-white/80 dark:bg-[#1e293b]/80 backdrop-blur-md border-b border-gray-200 dark:border-gray-800 z-10 sticky top-0 shadow-sm shrink-0">
            <div className="flex items-center gap-4">
                {onBack && (
                    <button
                        onClick={onBack}
                        className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-xl transition-colors text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-white"
                        title="Voltar para seleção de contas"
                    >
                        <Icon name="arrow_back" size={24} />
                    </button>
                )}
                <div className="bg-primary/10 p-2 rounded-xl text-primary shadow-inner">
                    <Icon name="rocket_launch" size={24} />
                </div>
                <div>
                    <h1 className="text-xl font-bold text-gray-800 dark:text-white leading-tight">{title}</h1>
                    <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-primary text-white tracking-wider">
                            PRO
                        </span>
                        <p className="text-xs text-gray-500 font-medium tracking-wide">ENTERPRISE EDITION</p>
                    </div>
                </div>
            </div>

            {onBack && (
                <button
                    onClick={onBack}
                    className="px-4 py-2 text-sm font-bold text-gray-500 hover:text-primary hover:bg-primary/5 rounded-lg transition-all flex items-center gap-2"
                >
                    <Icon name="swap_horiz" size={18} />
                    Trocar Conta
                </button>
            )}
        </div>

        <div className="flex-1 overflow-hidden relative flex flex-col">{children}</div>
    </div>
);

const ScheduledCampaignsModal = ({
    sessionId,
    onClose,
    onCancel
}: {
    sessionId: string;
    onClose: () => void;
    onCancel: (id: string) => void;
}) => {
    const [campaigns, setCampaigns] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState<'pending' | 'history'>('pending');

    const fetchCampaigns = async () => {
        try {
            const res = await authFetch(getApiUrl(`/api/sessions/${sessionId}/broadcasts`));
            if (res.ok) {
                const data = await res.json();
                setCampaigns(data);
            }
        } catch (e) {
            console.error('Erro ao buscar histórico de campanhas', e);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchCampaigns();
        const interval = setInterval(fetchCampaigns, 5000);
        return () => clearInterval(interval);
    }, [sessionId]);

    const handleDelete = async (id: string) => {
        if (!confirm('Deseja realmente apagar este registro do histórico?')) return;

        try {
            await authFetch(getApiUrl(`/api/sessions/${sessionId}/broadcast/${id}`), {
                method: 'DELETE'
            });
            setCampaigns(prev => prev.filter(c => c.id !== id));
            onCancel(id); // Opcional, mantido por paridade com o frontend
        } catch (e) {
            console.error('Erro ao deletar', e);
        }
    };

    const pendingCampaigns = campaigns.filter(c => c.status === 'scheduled' || c.status === 'running' || c.status === 'paused');
    const historyCampaigns = campaigns.filter(c => c.status === 'completed' || c.status === 'stopped');

    const displayCampaigns = activeTab === 'pending' ? pendingCampaigns : historyCampaigns;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-fade-in">
            <div className="bg-white dark:bg-[#1e293b] rounded-2xl shadow-2xl max-w-2xl w-full overflow-hidden flex flex-col max-h-[85vh]">
                <div className="p-5 border-b border-gray-100 dark:border-gray-700 flex justify-between items-center bg-gray-50 dark:bg-[#0b1120]">
                    <h3 className="font-bold text-lg text-gray-800 dark:text-white flex items-center gap-2">
                        <Icon name={activeTab === 'pending' ? 'event_available' : 'history'} className={activeTab === 'pending' ? 'text-blue-500' : 'text-purple-500'} />
                        Gerenciamento de Disparos
                    </h3>
                    <button onClick={onClose} className="p-2 hover:bg-gray-200 dark:hover:bg-gray-700 rounded-lg transition-colors text-gray-400 hover:text-red-500">
                        <Icon name="close" size={20} />
                    </button>
                </div>

                {/* Tabs */}
                <div className="flex px-5 pt-3 border-b border-gray-100 dark:border-gray-700 gap-6 bg-white dark:bg-[#1e293b]">
                    <button
                        onClick={() => setActiveTab('pending')}
                        className={`pb-3 text-sm font-bold flex items-center gap-2 transition-all border-b-2 ${activeTab === 'pending'
                            ? 'border-blue-500 text-blue-600 dark:text-blue-400'
                            : 'border-transparent text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
                            }`}
                    >
                        Agendados / Rodando
                        <span className="bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 py-0.5 px-2 rounded-full text-xs">
                            {pendingCampaigns.length}
                        </span>
                    </button>
                    <button
                        onClick={() => setActiveTab('history')}
                        className={`pb-3 text-sm font-bold flex items-center gap-2 transition-all border-b-2 ${activeTab === 'history'
                            ? 'border-purple-500 text-purple-600 dark:text-purple-400'
                            : 'border-transparent text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
                            }`}
                    >
                        Histórico / Concluídos
                        <span className="bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 py-0.5 px-2 rounded-full text-xs">
                            {historyCampaigns.length}
                        </span>
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto p-5 pb-8 space-y-4 bg-slate-50/50 dark:bg-[#0f172a]/50">
                    {loading ? (
                        <div className="flex items-center justify-center p-12">
                            <Icon name="sync" className="animate-spin text-gray-400" size={32} />
                        </div>
                    ) : displayCampaigns.length === 0 ? (
                        <div className="text-center py-12 text-gray-400">
                            <Icon name={activeTab === 'pending' ? 'event_busy' : 'history_toggle_off'} size={64} className="mx-auto mb-4 opacity-20" />
                            <p className="font-medium text-lg">Nenhum registro encontrado</p>
                            <p className="text-sm opacity-70 mt-1">Disparos {activeTab === 'pending' ? 'futuros' : 'passados'} aparecerão aqui.</p>
                        </div>
                    ) : (
                        displayCampaigns.map((camp) => (
                            <div key={camp.id} className="bg-white dark:bg-[#1e293b] p-5 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 flex justify-between items-center group hover:shadow-md transition-all">
                                <div>
                                    <div className="font-bold text-gray-800 dark:text-white text-base mb-1.5 flex items-center gap-2">
                                        {camp.name || `Campanha #${camp.id.split('_')[1]}`}
                                    </div>
                                    <div className="text-sm text-gray-500 flex items-center gap-4 mb-2">
                                        <span className="flex items-center gap-1 font-medium bg-gray-50 dark:bg-gray-800 px-2.5 py-1 rounded-md">
                                            <Icon name={activeTab === 'pending' ? 'schedule' : 'event'} size={14} className="text-gray-400" />
                                            {camp.scheduledAt ? new Date(camp.scheduledAt).toLocaleString() : new Date(camp.createdAt).toLocaleString()}
                                        </span>
                                        <span className="flex items-center gap-1 font-medium bg-gray-50 dark:bg-gray-800 px-2.5 py-1 rounded-md">
                                            <Icon name="groups" size={14} className="text-gray-400" />
                                            {camp.stats?.total || camp.audienceCount || 0} contatos
                                        </span>
                                    </div>

                                    <div className="flex items-center gap-2 mt-2">
                                        {camp.status === 'scheduled' && (
                                            <div className="text-xs text-blue-600 bg-blue-50 dark:bg-blue-900/20 px-2.5 py-1 rounded-md font-bold inline-flex items-center gap-1">
                                                <div className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" />
                                                Agendado
                                            </div>
                                        )}
                                        {camp.status === 'running' && (
                                            <div className="text-xs text-amber-600 bg-amber-50 dark:bg-amber-900/20 px-2.5 py-1 rounded-md font-bold inline-flex items-center gap-1">
                                                <Icon name="sync" size={12} className="animate-spin" />
                                                Rodando ({camp.progress || 0}%)
                                            </div>
                                        )}
                                        {camp.waiting && (
                                            <span className="text-xs text-gray-600 dark:text-gray-300">
                                                Em espera ({camp.waiting.reason}). Continua {new Date(camp.waiting.until).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
                                            </span>
                                        )}
                                        {camp.status === 'paused' && (
                                            <div className="text-xs text-gray-600 bg-gray-100 dark:bg-gray-800 px-2.5 py-1 rounded-md font-bold inline-flex items-center gap-1">
                                                <Icon name="pause" size={12} />
                                                Pausado
                                            </div>
                                        )}
                                        {camp.status === 'completed' && (
                                            <div className="text-xs text-emerald-600 bg-emerald-50 dark:bg-emerald-900/20 px-2.5 py-1 rounded-md font-bold inline-flex items-center gap-1">
                                                <Icon name="check_circle" size={12} />
                                                Concluído
                                            </div>
                                        )}
                                        {camp.status === 'stopped' && (
                                            <div className="text-xs text-red-600 bg-red-50 dark:bg-red-900/20 px-2.5 py-1 rounded-md font-bold inline-flex items-center gap-1">
                                                <Icon name="cancel" size={12} />
                                                Cancelado
                                            </div>
                                        )}

                                        <span className="text-[10px] text-gray-400 font-mono ml-2">ID: {camp.id}</span>
                                    </div>
                                </div>
                                <div className="flex items-center gap-2 pl-4 border-l border-gray-100 dark:border-gray-800">
                                    {camp.status === 'scheduled' && (
                                        <button
                                            onClick={() => {
                                                if (confirm('Deseja cancelar o agendamento? Ele será movido para o histórico.')) {
                                                    // Usando a rota de control para parar
                                                    authFetch(getApiUrl(`/api/sessions/${sessionId}/broadcast/${camp.id}/control`), {
                                                        method: 'POST',
                                                        headers: { 'Content-Type': 'application/json' },
                                                        body: JSON.stringify({ action: 'stop' })
                                                    }).then(fetchCampaigns);
                                                }
                                            }}
                                            className="p-2.5 text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-900/20 rounded-xl transition-colors"
                                            title="Parar Agendamento"
                                        >
                                            <Icon name="stop" size={22} />
                                        </button>
                                    )}
                                    <button
                                        onClick={() => handleDelete(camp.id)}
                                        className="p-2.5 text-red-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-xl transition-colors"
                                        title="Excluir Registro Definitivamente"
                                    >
                                        <Icon name="delete_sweep" size={22} />
                                    </button>
                                </div>
                            </div>
                        ))
                    )}
                </div>
            </div>
        </div>
    );
};

const BulkSenderContent = ({ session }: { session: Session }) => {
    const [step, setStep] = useState(1); // 1: Audience, 2: Message, 3: Settings, 4: Monitor
    const [audienceType, setAudienceType] = useState<'crm' | 'manual' | 'file' | 'tag'>('file');
    const [manualList, setManualList] = useState('');
    const [importedContacts, setImportedContacts] = useState<any[]>([]);
    const [crmStatus, setCrmStatus] = useState('all');
    const [selectedTag, setSelectedTag] = useState('');
    const [availableTags, setAvailableTags] = useState<string[]>([]);

    // === NOVO: Construtor Dinâmico de Sequência (Sequence Builder) ===
    const [sequence, setSequence] = useState<SequenceStep[]>([
        { id: Date.now().toString(), type: 'text', content: '' } // Bloco inicial default
    ]);
    // ================================================================

    const [options, setOptions] = useState({
        minDelay: 3000,
        maxDelay: 10000,
        batchSize: 10,
        batchDelay: 60000,
        scheduledAt: ''
    });
    const [activeCampaign, setActiveCampaign] = useState<Campaign | null>(null);
    const [scheduledCampaigns, setScheduledCampaigns] = useState<Campaign[]>([]);
    const [showScheduledModal, setShowScheduledModal] = useState(false);
    const [isDragging, setIsDragging] = useState(false);
    const [countdown, setCountdown] = useState<string>('');
    
    // === NOVO: Estados para Filtro de Números ===
    const [isFiltering, setIsFiltering] = useState(false);
    const [filterProgress, setFilterProgress] = useState({ current: 0, total: 0, validCount: 0 });
    // ===========================================

    // === NOVO: Biblioteca de Scripts ===
    const [scripts, setScripts] = useState<any[]>([]);
    const [isSavingScript, setIsSavingScript] = useState(false);
    // ===================================

    const handleBlockMediaUpload = (id: string, type: 'audio'|'image'|'video', e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = (ev) => {
            updateSequenceBlock(id, { mediaUrl: ev.target?.result as string });
        };
        reader.readAsDataURL(file);
    };

    const addSequenceBlock = (type: SequenceStep['type']) => {
        const newBlock: SequenceStep = { id: Date.now().toString() + Math.random(), type };
        if (type === 'delay') newBlock.ms = 5000;
        if (type === 'audio') newBlock.ptt = true;
        setSequence(prev => [...prev, newBlock]);
    };

    const removeSequenceBlock = (id: string) => {
        setSequence(prev => prev.filter(b => b.id !== id));
    };

    const updateSequenceBlock = (id: string, updates: Partial<SequenceStep>) => {
        setSequence(prev => prev.map(b => b.id === id ? { ...b, ...updates } : b));
    };

    const moveSequenceBlock = (id: string, direction: 'up' | 'down') => {
        setSequence(prev => {
            const index = prev.findIndex(b => b.id === id);
            if (index < 0) return prev;
            if (direction === 'up' && index === 0) return prev;
            if (direction === 'down' && index === prev.length - 1) return prev;
            
            const arr = [...prev];
            const swapIndex = direction === 'up' ? index - 1 : index + 1;
            [arr[index], arr[swapIndex]] = [arr[swapIndex], arr[index]];
            return arr;
        });
    };

    // --- FILE IMPORT LOGIC WITH EXTRA FIELDS ---
    const processFile = async (file: File) => {
        const reader = new FileReader();
        reader.onload = async (e) => {
            const data = e.target?.result;
            let contacts: any[] = [];

            if (file.name.endsWith('.xlsx') || file.name.endsWith('.xls') || file.name.endsWith('.csv')) {
                const XLSX = await import('xlsx');
                const workbook = XLSX.read(data, { type: 'binary' });
                const sheetName = workbook.SheetNames[0];
                const sheet = workbook.Sheets[sheetName];
                const json = XLSX.utils.sheet_to_json(sheet); // Get as object with headers

                contacts = json.map((row: any) => {
                    // Try to find a phone number column
                    const phoneKey = Object.keys(row).find(k => k.toLowerCase().includes('numero') || k.toLowerCase().includes('phone') || k.toLowerCase().includes('celular') || k.toLowerCase().includes('whatsapp'));
                    const nameKey = Object.keys(row).find(k => k.toLowerCase().includes('nome') || k.toLowerCase().includes('name'));

                    // Extra fields mapping
                    const extra1Key = Object.keys(row).find(k => k.toLowerCase().includes('extra1') || k.toLowerCase() === 'extra1');
                    const extra2Key = Object.keys(row).find(k => k.toLowerCase().includes('extra2') || k.toLowerCase() === 'extra2');
                    const extra3Key = Object.keys(row).find(k => k.toLowerCase().includes('extra3') || k.toLowerCase() === 'extra3');
                    const extra4Key = Object.keys(row).find(k => k.toLowerCase().includes('extra4') || k.toLowerCase() === 'extra4');

                    let number = phoneKey ? String(row[phoneKey]) : '';
                    const clean = number.replace(/\D/g, '');
                    const validNumber = withCountryCode(clean);

                    if (!validNumber) return null;

                    return {
                        chatId: `${validNumber}@s.whatsapp.net`,
                        name: nameKey ? String(row[nameKey]).trim() : '',
                        extra1: extra1Key ? String(row[extra1Key]).trim() : '',
                        extra2: extra2Key ? row[extra2Key] : '',
                        extra3: extra3Key ? row[extra3Key] : '',
                        extra4: extra4Key ? row[extra4Key] : ''
                    };
                }).filter(c => c !== null);

            } else if (file.name.endsWith('.txt')) {
                const text = data as string;
                contacts = text.split(/[\n,;]/g).map(line => {
                    const clean = line.replace(/\D/g, '');
                    const validNumber = withCountryCode(clean);
                    if (!validNumber) return null;
                    return {
                        chatId: `${validNumber}@s.whatsapp.net`,
                        name: ''
                    };
                }).filter(c => c !== null);
            }

            // Remove duplicates
            const uniqueContacts = Array.from(new Set(contacts.map(c => c.chatId)))
                .map(id => contacts.find(c => c.chatId === id));

            setImportedContacts(uniqueContacts);
        };

        if (file.name.endsWith('.txt')) {
            reader.readAsText(file);
        } else {
            reader.readAsBinaryString(file);
        }
    };

    const onDrop = useCallback((e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(false);
        const files = Array.from(e.dataTransfer.files);
        if (files.length > 0) processFile(files[0]);
    }, []);

    const onDragOver = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(true);
    };

    const onDragLeave = (e: React.DragEvent) => {
        e.preventDefault();
        setIsDragging(false);
    };

    // --- COMPUTED ---
    const manuallyParsedContacts = () => {
        if (audienceType === 'file') return importedContacts;
        if (!manualList) return [];
        return manualList
            .split('\n')
            .map((l) => l.trim())
            .filter((l) => l.length > 8)
            .map((l) => ({
                chatId: l.includes('@') ? l : `${withCountryCode(l.replace(/\D/g, '')) ?? l.replace(/\D/g, '')}@s.whatsapp.net`,
                name: ''
            }));
    };

    const fetchTags = async () => {
        if (!session?.id) return;
        try {
            const res = await authFetch(getApiUrl(`/api/sessions/${session.id}/tags`));
            if (res.ok) {
                const data = await res.json();
                setAvailableTags(data);
            }
        } catch (e) {
            console.error('Failed to fetch tags', e);
        }
    };

    const fetchCampaignStatus = async () => {
        if (!session?.id) return;

        // Fetch active/immediate campaign
        if (activeCampaign?.id) {
            try {
                const res = await authFetch(getApiUrl(`/api/sessions/${session.id}/broadcast/${activeCampaign.id}?t=${Date.now()}`), {
                    cache: 'no-store'
                });
                if (res.ok) {
                    const data = await res.json();
                    setActiveCampaign(data);
                }
            } catch (e) {
                console.error('Erro ao atualizar status:', e);
            }
        }

        // Fetch all campaigns to update scheduled list
        try {
            // Assumimos que a responsabilidade do fetch de tudo agora é do Modal (que busca a rota list() e gerencia History e Pending).
            // Manteremos apenas uma checagem rápida pro botão de Agendamentos "piscar" ou mostrar contagem inicial.
            const res = await authFetch(getApiUrl(`/api/sessions/${session.id}/broadcasts`));
            if (res.ok) {
                const data: any[] = await res.json();
                setScheduledCampaigns(data.filter(c => c.status === 'scheduled' || c.status === 'running' || c.status === 'paused'));
            }
        } catch (e) { }
    };

    useEffect(() => {
        let interval: any;
        if ((step === 4 && activeCampaign?.id) || scheduledCampaigns.length > 0) {
            interval = setInterval(fetchCampaignStatus, 2000);
        } else {
            // Atualizar contadores em idle também mas com menos frequencia
            interval = setInterval(fetchCampaignStatus, 15000);
        }
        return () => clearInterval(interval);
    }, [step, activeCampaign?.id, session?.id, scheduledCampaigns.length]);

    // Countdown Logic for Active Scheduled Campaign (if we ever view one specifically)
    // Removed strict dependency on just one active scheduled campaign

    useEffect(() => {
        if (session?.id) {
            fetchTags();
            fetchScripts();
        }
    }, [session]);

    const fetchScripts = async () => {
        if (!session?.id) return;
        try {
            const res = await authFetch(getApiUrl(`/api/sessions/${session.id}/broadcast-scripts`));
            const data = await res.json();
            setScripts(data);
        } catch (e) {
            console.error('Erro ao buscar scripts:', e);
        }
    };

    const handleSaveScript = async () => {
        if (!session?.id) return;
        const name = prompt('Dê um nome para este script:');
        if (!name) return;

        setIsSavingScript(true);
        // Limpar payloads antes de salvar
        const scriptData = sequence.map(({ id, ...rest }) => rest);

        try {
            const res = await authFetch(getApiUrl(`/api/sessions/${session.id}/broadcast-scripts`), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name, sequence_data: scriptData })
            });

            if (res.ok) {
                alert('✅ Script salvo na biblioteca!');
                fetchScripts();
            } else {
                alert('Erro ao salvar script');
            }
        } catch (e) {
            console.error(e);
            alert('Erro de conexão ao salvar script');
        } finally {
            setIsSavingScript(false);
        }
    };

    const handleLoadScript = (script: any) => {
        if (!confirm(`Deseja carregar o script "${script.name}"? Isso substituirá sua sequência atual.`)) return;
        
        // Re-injetar IDs únicos para os blocos da interface
        const restored = script.sequence_data.map((block: any) => ({
            ...block,
            id: `block_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`
        }));
        setSequence(restored);
    };

    const handleDeleteScript = async (scriptId: string) => {
        if (!confirm('Deseja excluir este script da biblioteca?')) return;
        try {
            const res = await authFetch(getApiUrl(`/api/sessions/${session.id}/broadcast-scripts/${scriptId}`), {
                method: 'DELETE'
            });
            if (res.ok) {
                fetchScripts();
            }
        } catch (e) {
            console.error(e);
        }
    };

    // Escutar progresso do filtro via Socket
    useSocket({
        events: {
            filterProgress: (data: any) => {
                if (data.sessionId === session?.id) {
                    setFilterProgress(data);
                }
            }
        }
    });

    const handleFilterNumbers = async () => {
        if (!session?.id) return;
        const contacts = manuallyParsedContacts();
        if (contacts.length === 0) {
            alert('Importe ou insira uma lista de números primeiro.');
            return;
        }

        if (!confirm(`Deseja validar ${contacts.length} números? Isso pode levar algum tempo dependendo do tamanho da lista.`)) {
            return;
        }

        setIsFiltering(true);
        setFilterProgress({ current: 0, total: contacts.length, validCount: 0 });

        try {
            const rawNumbers = contacts.map(c => c.chatId.split('@')[0]);
            const res = await authFetch(getApiUrl(`/api/sessions/${session.id}/filter-numbers`), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ numbers: rawNumbers })
            });

            if (res.ok) {
                const checked = await res.json(); // Array de {number, exists, jid}
                
                // Mapear de volta para o formato de contato mantendo nomes se houver
                const filtered = checked.map((item: any) => {
                    const original = contacts.find((c: any) => c.chatId.includes(item.number));
                    return {
                        chatId: item.jid,
                        name: original?.name || ''
                    };
                });

                setImportedContacts(filtered);
                // Se for lista manual, atualizamos ela também para refletir a limpeza
                if (audienceType === 'manual') {
                    setManualList(filtered.map((c: any) => c.chatId.split('@')[0]).join('\n'));
                }

                alert(`Filtro concluído!\nTotal analisado: ${contacts.length}\nNúmeros válidos: ${filtered.length}\nNúmeros removidos: ${contacts.length - filtered.length}`);
            } else {
                const err = await res.json();
                alert(`Erro ao filtrar: ${err.error || 'Erro desconhecido'}`);
            }
        } catch (e) {
            console.error(e);
            alert('Erro de conexão ao processar filtro.');
        } finally {
            setIsFiltering(false);
        }
    };

    const handleStartCampaign = async () => {
        if (!session?.id) return;

        let audience: any[] = [];
        if (audienceType === 'crm') {
            const res = await authFetch(getApiUrl(`/api/sessions/${session.id}/leads`));
            const leads = await res.json();
            if (crmStatus === 'all') audience = leads;
            else audience = leads.filter((l: any) => l.status === crmStatus);
        } else if (audienceType === 'tag') {
            const res = await authFetch(getApiUrl(`/api/sessions/${session.id}/leads?tag=${selectedTag}`));
            const leads = await res.json();
            audience = leads;
        } else {
            audience = manuallyParsedContacts();
        }

        if (audience.length === 0) {
            alert('Nenhum contato selecionado!');
            return;
        }

        const campaignId = `camp_${Date.now()}`;
        const scheduledTimestamp = options.scheduledAt ? new Date(options.scheduledAt).getTime() : null;
        const isScheduled = !!scheduledTimestamp;

        if (isScheduled && scheduledTimestamp < Date.now()) {
            alert('A data e hora de agendamento deve ser no futuro.');
            return;
        }

        // Clean payload from UI-specific identifiers
        const builtMessageConfig = sequence.map(({ id, ...rest }) => rest);
        
        if (builtMessageConfig.filter(s => s.type !== 'delay').length === 0) {
            alert('Configure ao menos uma mensagem (Texto, Áudio, Imagem ou Vídeo) para iniciar o disparo.');
            return;
        }

        try {
            const res = await authFetch(getApiUrl(`/api/sessions/${session.id}/broadcast`), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    campaignId,
                    audience,
                    messageConfig: builtMessageConfig,
                    options: {
                        ...options,
                        scheduledAt: scheduledTimestamp
                    }
                })
            });

            if (res.ok) {
                const campaign = await res.json();

                if (isScheduled) {
                    setScheduledCampaigns(prev => [...prev, campaign]);
                    alert('✅ Campanha agendada com sucesso! Você pode agendar outra ou visualizar na lista de agendamentos.');
                    // Reset options for next schedule? Maybe unnecessary, better keep config
                    // Ideally reset scheduledAt to avoid double sending same schedule
                    setOptions(prev => ({ ...prev, scheduledAt: '' }));
                } else {
                    setActiveCampaign(campaign);
                    setStep(4);
                }
            } else alert(await readError(res, 'Erro ao iniciar campanha'));
        } catch (e) {
            console.error(e);
            alert('Erro de conexão');
        }
    };

    const handleControl = async (action: 'pause' | 'resume' | 'stop', campaignId?: string) => {
        if (!session?.id) return;
        const targetId = campaignId || activeCampaign?.id;
        if (!targetId) return;

        await authFetch(getApiUrl(`/api/sessions/${session.id}/broadcast/${targetId}/control`), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action })
        });

        // Immediate update
        fetchCampaignStatus();

        // Logic for removing from list if stopped
        if (action === 'stop' && campaignId) {
            setScheduledCampaigns(prev => prev.filter(c => c.id !== campaignId));
        }
    };

    const insertVariableIntoBlock = (id: string, variable: string) => {
        setSequence(prev => prev.map(b => b.id === id ? { ...b, content: (b.content || '') + variable } : b));
    };

    return (
        <div className="flex flex-col h-full overflow-hidden relative">
            {showScheduledModal && (
                <ScheduledCampaignsModal
                    sessionId={session.id}
                    onClose={() => setShowScheduledModal(false)}
                    onCancel={(id) => handleControl('stop', id)}
                />
             )}

            {/* Modal de Progresso do Filtro (Premium UI) */}
            {isFiltering && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-gray-900/60 backdrop-blur-sm p-4">
                    <div className="bg-white dark:bg-[#1e293b] w-full max-w-md rounded-3xl shadow-2xl border border-gray-100 dark:border-gray-800 p-8 animate-scale-in flex flex-col items-center text-center">
                        <div className="w-20 h-20 bg-amber-100 dark:bg-amber-900/30 rounded-full flex items-center justify-center mb-6 text-amber-500 relative">
                            <div className="absolute inset-0 rounded-full border-4 border-amber-500/20 border-t-amber-500 animate-spin" />
                            <Icon name="verified_user" size={40} />
                        </div>
                        
                        <h2 className="text-2xl font-black text-gray-900 dark:text-white mb-2 tracking-tight">Validando Contatos</h2>
                        <p className="text-gray-500 dark:text-gray-400 text-sm mb-8">
                            Verificando quais números possuem conta ativa no WhatsApp para garantir a entrega.
                        </p>

                        <div className="w-full bg-gray-100 dark:bg-gray-800 h-4 rounded-full overflow-hidden mb-4 p-1 shadow-inner">
                            <div 
                                className="h-full bg-gradient-to-r from-amber-400 to-orange-500 rounded-full transition-all duration-500 shadow-sm"
                                style={{ width: `${(filterProgress.current / filterProgress.total) * 100}%` }}
                            />
                        </div>

                        <div className="grid grid-cols-3 gap-4 w-full">
                            <div className="p-3 bg-gray-50 dark:bg-gray-800/50 rounded-2xl">
                                <div className="text-xs font-bold text-gray-400 uppercase mb-1">Total</div>
                                <div className="text-lg font-black dark:text-white">{filterProgress.total}</div>
                            </div>
                            <div className="p-3 bg-blue-50 dark:bg-blue-900/10 rounded-2xl">
                                <div className="text-xs font-bold text-blue-400 uppercase mb-1">Lidos</div>
                                <div className="text-lg font-black text-blue-600 dark:text-blue-400">{filterProgress.current}</div>
                            </div>
                            <div className="p-3 bg-green-50 dark:bg-green-900/10 rounded-2xl">
                                <div className="text-xs font-bold text-green-400 uppercase mb-1">Válidos</div>
                                <div className="text-lg font-black text-green-600 dark:text-green-400">{filterProgress.validCount}</div>
                            </div>
                        </div>

                        <div className="mt-8 flex items-center gap-2 text-xs font-bold py-2 px-4 bg-amber-500/10 text-amber-600 rounded-full animate-pulse">
                            <Icon name="bolt" size={14} />
                            POWERED BY WHATSAPP API
                        </div>
                    </div>
                </div>
            )}

            {/* Header extension for Scheduled Count */}
            <div className="absolute top-4 right-6 z-20">
                <button
                    onClick={() => setShowScheduledModal(true)}
                    className={`flex items-center gap-2 px-4 py-2 rounded-full font-bold text-sm shadow-sm transition-all ${scheduledCampaigns.length > 0
                        ? 'bg-blue-500 text-white hover:bg-blue-600 animate-pulse-slow'
                        : 'bg-white/50 text-gray-400 hover:bg-white hover:text-blue-500'
                        }`}
                >
                    <Icon name="event" size={18} />
                    Agendamentos
                    {scheduledCampaigns.length > 0 && (
                        <span className="bg-white text-blue-600 px-1.5 rounded-full text-xs">
                            {scheduledCampaigns.length}
                        </span>
                    )}
                </button>
            </div>

            {/* Main Interaction Area */}
            <div className="flex-1 flex flex-col min-h-0 p-4 lg:p-6">
                <div className="max-w-5xl mx-auto w-full flex flex-col flex-1 min-h-0">
                    {/* Wizard Steps */}
                    <div className="flex items-center gap-3 mb-4 shrink-0">
                        {[1, 2, 3].map((s) => (
                            <div
                                key={s}
                                className={`flex items-center gap-3 transition-opacity ${step === s || step > s ? 'opacity-100' : 'opacity-40'}`}
                            >
                                <div
                                    className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold border-2 ${step >= s
                                        ? 'border-primary text-primary bg-primary/5'
                                        : 'border-gray-300 text-gray-400'
                                        }`}
                                >
                                    {s}
                                </div>
                                {step === s && (
                                    <span className="font-bold text-sm text-gray-800 dark:text-white">
                                        {s === 1
                                            ? 'Definir Público'
                                            : s === 2
                                                ? 'Criar Mensagem'
                                                : 'Configurações'}
                                    </span>
                                )}
                                {s < 3 && <div className="w-8 h-[2px] bg-gray-200 dark:bg-gray-700 mx-1" />}
                            </div>
                        ))}
                    </div>

                    {step < 4 ? (
                        <>
                            {/* STEP 1: AUDIENCE */}
                            {step === 1 && (
                                <div className="animate-slide-up flex flex-col flex-1 min-h-0">
                                    <div className="flex gap-3 overflow-x-auto pb-2 scrollbar-none mb-4 shrink-0">
                                        {[
                                            {
                                                id: 'file',
                                                icon: 'upload_file',
                                                label: 'Importar Arquivo',
                                                desc: 'CSV, XLSX, TXT'
                                            },
                                            { id: 'crm', icon: 'view_kanban', label: 'Usar CRM', desc: 'Leads' },
                                            { id: 'tag', icon: 'local_offer', label: 'Por Tag', desc: 'Segmentação' },
                                            { id: 'manual', icon: 'edit_note', label: 'Lista Manual', desc: 'Cola' }
                                        ].map((opt) => (
                                            <button
                                                key={opt.id}
                                                onClick={() => setAudienceType(opt.id as any)}
                                                className={`flex-1 min-w-[160px] p-3 rounded-xl border-2 text-left transition-all flex items-center gap-3 ${audienceType === opt.id
                                                    ? 'border-primary bg-primary/5 shadow-md'
                                                    : 'border-gray-200 dark:border-gray-700 bg-white dark:bg-[#1e293b] hover:border-primary/30'
                                                    }`}
                                            >
                                                <div
                                                    className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${audienceType === opt.id
                                                        ? 'bg-primary text-white'
                                                        : 'bg-gray-100 dark:bg-gray-800 text-gray-500'
                                                        }`}
                                                >
                                                    <Icon name={opt.icon} size={16} />
                                                </div>
                                                <div>
                                                    <div className="font-bold text-gray-800 dark:text-white">
                                                        {opt.label}
                                                    </div>
                                                    <div className="text-xs text-gray-500">{opt.desc}</div>
                                                </div>
                                            </button>
                                        ))}
                                    </div>

                                    {audienceType === 'file' && (
                                        <div
                                            className={`flex-1 border-2 border-dashed rounded-2xl p-6 text-center transition-all flex flex-col items-center justify-center ${isDragging
                                                ? 'border-primary bg-primary/5 scale-[1.01]'
                                                : 'border-gray-300 dark:border-gray-700 bg-white dark:bg-[#1e293b]'
                                                }`}
                                            onDrop={onDrop}
                                            onDragOver={onDragOver}
                                            onDragLeave={onDragLeave}
                                        >
                                            <div className="w-14 h-14 bg-blue-50 dark:bg-blue-900/20 rounded-full flex items-center justify-center mx-auto mb-3 text-blue-500">
                                                <Icon name="cloud_upload" size={28} />
                                            </div>
                                            <h3 className="text-base font-bold text-gray-800 dark:text-white mb-1">
                                                Arraste e solte seu arquivo aqui
                                            </h3>
                                            <p className="text-gray-500 mb-4 text-sm">
                                                Suporta Excel (.xlsx), CSV ou Texto (.txt)<br />
                                                <span className="text-xs opacity-70">Reconhece colunas: numero, nome, extra1, extra2, extra3, extra4</span>
                                            </p>
                                            <label className="inline-block">
                                                <span className="px-8 py-3 bg-gray-900 dark:bg-white text-white dark:text-gray-900 rounded-xl font-bold cursor-pointer hover:opacity-90 transition-opacity">
                                                    Buscar no Computador
                                                </span>
                                                <input
                                                    type="file"
                                                    className="hidden"
                                                    accept=".xlsx,.xls,.csv,.txt"
                                                    onChange={(e) =>
                                                        e.target.files?.[0] && processFile(e.target.files[0])
                                                    }
                                                />
                                            </label>
                                            {
                                                importedContacts.length > 0 && (
                                                    <div className="mt-4 flex flex-col items-center gap-4">
                                                        <div className="p-3 bg-green-50 dark:bg-green-900/10 rounded-xl inline-flex items-center gap-2 text-green-700 dark:text-green-400 text-sm">
                                                            <Icon name="check_circle" />
                                                            <span className="font-bold">
                                                                {importedContacts.length} contatos carregados com sucesso!
                                                            </span>
                                                        </div>

                                                        {/* Botão de Filtro Premium */}
                                                        <button 
                                                            onClick={handleFilterNumbers}
                                                            disabled={isFiltering}
                                                            className="flex items-center gap-2 px-6 py-3 bg-gradient-to-r from-amber-400 to-orange-500 text-white rounded-2xl font-black text-sm shadow-xl shadow-orange-500/20 hover:scale-[1.02] active:scale-[0.98] transition-all disabled:opacity-50 tracking-wider uppercase"
                                                        >
                                                            <Icon name="verified_user" size={20} />
                                                            Validar Números (WhatsApp Check)
                                                        </button>
                                                    </div>
                                                )
                                            }
                                        </div >
                                    )}

                                    {
                                        audienceType === 'manual' && (
                                            <div className="flex flex-col flex-1 gap-4">
                                                <textarea
                                                    value={manualList}
                                                    onChange={(e) => setManualList(e.target.value)}
                                                    className="w-full flex-1 min-h-[120px] max-h-[300px] p-4 rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#1e293b] text-gray-800 dark:text-white outline-none focus:ring-2 focus:ring-primary/50 text-base font-mono shadow-inner"
                                                    placeholder="5511999999999&#10;5511888888888"
                                                />
                                                <div className="flex gap-2 shrink-0">
                                                    <button 
                                                        onClick={handleFilterNumbers}
                                                        disabled={isFiltering || !manualList.trim()}
                                                        className="flex-1 flex items-center justify-center gap-2 py-3 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-bold text-sm transition-all disabled:opacity-50"
                                                    >
                                                        <Icon name="verified_user" size={18} /> Validar Lista
                                                    </button>
                                                    <button 
                                                        onClick={() => setManualList('')}
                                                        className="px-4 py-3 bg-gray-100 dark:bg-gray-800 text-gray-500 hover:text-red-500 rounded-xl transition-colors"
                                                    >
                                                        <Icon name="delete_sweep" size={20} />
                                                    </button>
                                                </div>
                                            </div>
                                        )
                                    }

                                    {
                                        audienceType === 'crm' && (
                                            <div className="bg-white dark:bg-[#1e293b] p-8 rounded-2xl border border-gray-200 dark:border-gray-700">
                                                <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-3">
                                                    Status do Lead
                                                </label>
                                                <select
                                                    value={crmStatus}
                                                    onChange={(e) => setCrmStatus(e.target.value)}
                                                    className="w-full p-4 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-[#0b1120] text-gray-800 dark:text-white outline-none text-lg"
                                                >
                                                    <option value="all">Todos os Leads</option>
                                                    <option value="new">🆕 Novos</option>
                                                    <option value="interested">⚡ Interessados</option>
                                                    <option value="negotiation">💼 Em Negociação</option>
                                                    <option value="closed">✅ Clientes Fechados</option>
                                                </select>
                                            </div>
                                        )
                                    }

                                    {
                                        audienceType === 'tag' && (
                                            <div className="bg-white dark:bg-[#1e293b] p-8 rounded-2xl border border-gray-200 dark:border-gray-700">
                                                <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-4">
                                                    Selecione uma Tag
                                                </label>
                                                {availableTags.length === 0 ? (
                                                    <div className="text-center p-8 text-gray-400 bg-gray-50 dark:bg-[#0b1120] rounded-xl border border-dashed border-gray-200 dark:border-gray-700">
                                                        <Icon
                                                            name="label_off"
                                                            size={32}
                                                            className="mx-auto mb-2 opacity-50"
                                                        />
                                                        <p>Nenhuma tag encontrada.</p>
                                                        <p className="text-xs">
                                                            Cadastre clientes com tags no menu "Cadastrar Cliente".
                                                        </p>
                                                    </div>
                                                ) : (
                                                    <div className="flex flex-wrap gap-3">
                                                        {availableTags.map((tag) => (
                                                            <button
                                                                key={tag}
                                                                onClick={() => setSelectedTag(tag)}
                                                                className={`px-4 py-3 rounded-xl border text-sm font-bold transition-all flex items-center gap-2 ${selectedTag === tag
                                                                    ? 'bg-primary text-white border-primary shadow-lg shadow-primary/20 scale-105'
                                                                    : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-400 border-gray-200 dark:border-gray-700 hover:border-primary/30'
                                                                    }`}
                                                            >
                                                                <Icon name="local_offer" size={16} /> #{tag}
                                                            </button>
                                                        ))}
                                                    </div>
                                                )}
                                                {selectedTag && (
                                                    <div className="mt-6 p-4 bg-primary/5 border border-primary/10 rounded-xl flex items-center gap-3 text-primary animate-fade-in">
                                                        <Icon name="check_circle" />
                                                        <span className="font-bold">Tag "#{selectedTag}" selecionada.</span>
                                                    </div>
                                                )}
                                            </div>
                                        )
                                    }

                                    {/* Navigation Button */}
                                    <div className="pt-4 border-t border-gray-100 dark:border-gray-800 flex gap-4 shrink-0 mt-auto">
                                        <button
                                            onClick={() => setStep(2)}
                                            className="flex-1 py-3 bg-primary hover:bg-primary-dark text-white rounded-xl font-bold text-base shadow-lg shadow-primary/20 hover:shadow-primary/40 transition-all flex items-center justify-center gap-3"
                                        >
                                            PRÓXIMO <Icon name="arrow_forward" />
                                        </button>
                                    </div>
                                </div >
                            )}

                            {/* STEP 2: SEQUÊNCIA DE MENSAGENS (Sequence Builder Dinâmico) */}
                            {step === 2 && (
                                <div className="animate-slide-up flex flex-col flex-1 min-h-0 gap-4 overflow-y-auto custom-scrollbar pb-10">

                                    <div className="bg-gradient-to-r from-primary/5 to-purple-500/5 p-4 rounded-t-2xl border-b-2 border-primary/20 flex flex-col items-center shrink-0">
                                        <h3 className="text-lg font-black text-gray-900 dark:text-white flex items-center gap-2">
                                            <Icon name="view_timeline" className="text-primary" /> Construtor de Sequência
                                        </h3>
                                        <p className="text-xs text-gray-500">Adicione os blocos na ordem que deseja enviar para cada contato.</p>
                                    </div>

                                    <div className="flex flex-col gap-3 px-2 flex-1">
                                        
                                        {/* Biblioteca de Scripts (Módulo de Produtividade) */}
                                        <div className="bg-white dark:bg-[#1e293b] p-4 rounded-2xl border border-gray-100 dark:border-gray-800 shadow-sm animate-fade-in shrink-0">
                                            <div className="flex items-center justify-between mb-3">
                                                <h4 className="text-[10px] font-black uppercase text-gray-400 flex items-center gap-2 tracking-widest">
                                                    <Icon name="library_books" size={14} /> Biblioteca de Scripts
                                                </h4>
                                                <button 
                                                    onClick={handleSaveScript}
                                                    disabled={isSavingScript || sequence.length === 0}
                                                    className="text-[10px] font-bold bg-primary/10 text-primary px-3 py-1 rounded-full hover:bg-primary/20 transition-all flex items-center gap-1 uppercase tracking-tighter"
                                                >
                                                    <Icon name="save" size={12} /> Salvar como Modelo
                                                </button>
                                            </div>
                                            
                                            {scripts.length === 0 ? (
                                                <p className="text-[10px] text-gray-400 italic">Você ainda não tem modelos salvos. Crie uma sequência e clique em "Salvar" para reutilizar depois.</p>
                                            ) : (
                                                <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
                                                    {scripts.map(s => (
                                                        <div key={s.id} className="group relative flex items-center">
                                                            <button 
                                                                onClick={() => handleLoadScript(s)}
                                                                className="bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 px-4 py-2.5 rounded-xl text-xs font-bold text-gray-600 dark:text-gray-300 hover:border-primary hover:text-primary transition-all whitespace-nowrap flex items-center gap-2 shadow-sm"
                                                            >
                                                                <Icon name="description" size={14} className="opacity-50" /> {s.name}
                                                            </button>
                                                            <button 
                                                                onClick={() => handleDeleteScript(s.id)}
                                                                className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-red-500 text-white rounded-full opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center shadow-md hover:scale-110 active:scale-95"
                                                            >
                                                                <Icon name="close" size={12} />
                                                            </button>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>

                                        {sequence.map((block, index) => (
                                            <div key={block.id} className="relative group flex items-stretch gap-3 animate-fade-in-up">
                                                
                                                {/* Controles Laterais (Ordem / Lixeira) */}
                                                <div className="flex flex-col gap-1 w-10 shrink-0 opacity-40 group-hover:opacity-100 transition-opacity pt-4 items-center">
                                                    <div className="flex flex-col gap-0.5 bg-gray-100 dark:bg-[#1e293b] rounded-md overflow-hidden pb-1 border border-gray-200 dark:border-gray-700">
                                                        <button onClick={() => moveSequenceBlock(block.id, 'up')} disabled={index === 0} className="p-1 hover:bg-gray-200 dark:hover:bg-gray-700 disabled:opacity-30">
                                                            <Icon name="keyboard_arrow_up" size={16} />
                                                        </button>
                                                        <button onClick={() => moveSequenceBlock(block.id, 'down')} disabled={index === sequence.length - 1} className="p-1 hover:bg-gray-200 dark:hover:bg-gray-700 disabled:opacity-30">
                                                            <Icon name="keyboard_arrow_down" size={16} />
                                                        </button>
                                                    </div>
                                                    <span className="text-xs font-bold text-gray-400 font-mono my-1">{index + 1}º</span>
                                                    <button onClick={() => removeSequenceBlock(block.id)} className="w-8 h-8 rounded-full bg-red-50 text-red-500 hover:bg-red-500 hover:text-white transition-colors flex items-center justify-center mt-auto">
                                                        <Icon name="delete" size={16} />
                                                    </button>
                                                </div>

                                                {/* Card do Bloco */}
                                                <div className={`flex-1 bg-white dark:bg-[#1e293b] rounded-2xl border-2 transition-all p-4 shadow-sm ${
                                                    block.type === 'text' ? 'border-primary' :
                                                    block.type === 'audio' ? 'border-green-500' :
                                                    block.type === 'image' ? 'border-orange-400' :
                                                    block.type === 'video' ? 'border-purple-500' :
                                                    'border-amber-400 bg-amber-50/30 dark:bg-amber-900/10'
                                                }`}>
                                                    
                                                    {/* Header do Card */}
                                                    <div className="flex items-center gap-3 mb-4 pb-3 border-b border-gray-100 dark:border-gray-700/50">
                                                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center text-white ${
                                                            block.type === 'text' ? 'bg-primary' :
                                                            block.type === 'audio' ? 'bg-green-500' :
                                                            block.type === 'image' ? 'bg-orange-400' :
                                                            block.type === 'video' ? 'bg-purple-500' :
                                                            'bg-amber-500'
                                                        }`}>
                                                            <Icon name={
                                                                block.type === 'text' ? 'chat' :
                                                                block.type === 'audio' ? 'mic' :
                                                                block.type === 'image' ? 'image' :
                                                                block.type === 'video' ? 'movie' : 'timer'
                                                            } size={16} />
                                                        </div>
                                                        <div className="font-bold text-gray-900 dark:text-white uppercase text-sm">
                                                            {block.type === 'text' && 'Mensagem de Texto'}
                                                            {block.type === 'audio' && 'Áudio (Gravação)'}
                                                            {block.type === 'image' && 'Imagem / Foto'}
                                                            {block.type === 'video' && 'Vídeo'}
                                                            {block.type === 'delay' && 'Aguardar / Delay'}
                                                        </div>
                                                    </div>

                                                    {/* Opções internas por tipo */}
                                                    {block.type === 'text' && (
                                                        <div className="space-y-3">
                                                            <div className="flex gap-2 flex-wrap">
                                                                <span className="text-xs font-bold text-gray-400 uppercase py-1">Variáveis:</span>
                                                                {['{nome}', '{numero}', '{extra1}', '{extra2}', '{extra3}', '{extra4}'].map(v => (
                                                                    <button key={v} onClick={() => insertVariableIntoBlock(block.id, v)}
                                                                        className="px-2 py-1 bg-gray-100 dark:bg-gray-800 hover:bg-primary/10 hover:text-primary text-xs rounded-md border border-gray-200 dark:border-gray-700"
                                                                    >{v}</button>
                                                                ))}
                                                            </div>
                                                            <textarea
                                                                value={block.content || ''}
                                                                onChange={e => updateSequenceBlock(block.id, { content: e.target.value })}
                                                                className="w-full min-h-[100px] p-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-[#0b1120] text-gray-800 dark:text-white outline-none resize-none text-sm focus:ring-2 focus:ring-primary/50"
                                                                placeholder="Escreva a mensagem aqui..."
                                                            />
                                                        </div>
                                                    )}

                                                    {(block.type === 'audio' || block.type === 'image' || block.type === 'video') && (
                                                        <div className="space-y-3">
                                                            <div className="relative border-2 border-dashed border-gray-300 dark:border-gray-700 rounded-xl p-5 hover:bg-gray-50 dark:hover:bg-[#0b1120] text-center cursor-pointer group">
                                                                <input type="file" accept={`${block.type}/*`} onChange={e => handleBlockMediaUpload(block.id, block.type as any, e)} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
                                                                
                                                                {block.mediaUrl ? (
                                                                    block.type === 'image' ? <img src={block.mediaUrl} alt="Preview" className="max-h-32 mx-auto rounded-lg object-cover" /> :
                                                                    block.type === 'video' ? <video src={block.mediaUrl} className="max-h-32 mx-auto rounded-lg" controls /> :
                                                                    <div className="p-3 bg-green-50 text-green-600 rounded-xl font-bold flex items-center justify-center gap-2"><Icon name="check_circle" /> Áudio carregado</div>
                                                                ) : (
                                                                    <div className="pointer-events-none">
                                                                        <div className="w-10 h-10 bg-gray-100 dark:bg-gray-800 text-gray-400 rounded-full flex items-center justify-center mx-auto mb-2 group-hover:scale-110 transition-transform">
                                                                            <Icon name={block.type === 'audio' ? 'upload_file' : 'add_photo_alternate'} size={22} />
                                                                        </div>
                                                                        <p className="font-bold text-sm text-gray-600 dark:text-gray-300">Selecione o arquivo de {block.type}</p>
                                                                    </div>
                                                                )}
                                                            </div>
                                                            
                                                            {block.type === 'audio' && (
                                                                <label className="flex items-center gap-3 cursor-pointer p-3 bg-gray-50 dark:bg-[#0b1120] rounded-xl border border-gray-100 dark:border-gray-700">
                                                                    <input type="checkbox" checked={block.ptt} onChange={e => updateSequenceBlock(block.id, { ptt: e.target.checked })} className="w-4 h-4 text-green-500 rounded" />
                                                                    <span className="text-sm font-medium flex items-center gap-2 dark:text-gray-300"><Icon name="mic" size={16} /> Enviar como Mensagem de Voz (PTT)</span>
                                                                </label>
                                                            )}
                                                            {(block.type === 'image' || block.type === 'video') && (
                                                                <input
                                                                    type="text"
                                                                    value={block.caption || ''}
                                                                    onChange={e => updateSequenceBlock(block.id, { caption: e.target.value })}
                                                                    placeholder={`Legenda da ${block.type === 'image' ? 'imagem' : 'vídeo'} (opcional)...`}
                                                                    className="w-full p-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-[#0b1120] text-sm text-gray-800 dark:text-white outline-none focus:ring-2 focus:ring-primary/50"
                                                                />
                                                            )}
                                                        </div>
                                                    )}

                                                    {block.type === 'delay' && (
                                                        <div className="flex items-center gap-4 bg-white dark:bg-[#0b1120] p-4 rounded-xl border border-amber-200 dark:border-amber-700/50">
                                                            <div className="flex-1">
                                                                <p className="text-xs font-bold text-amber-600 mb-1">Aguardar (em segundos):</p>
                                                                <input type="range" min="1" max="60" value={(block.ms || 5000) / 1000} onChange={e => updateSequenceBlock(block.id, { ms: Number(e.target.value) * 1000 })} className="w-full h-2 bg-amber-200 rounded-lg appearance-none cursor-pointer" />
                                                            </div>
                                                            <div className="bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 font-bold text-xl px-4 py-2 rounded-lg font-mono">
                                                                {(block.ms || 5000) / 1000}s
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        ))}

                                        {sequence.length === 0 && (
                                            <div className="text-center p-10 bg-gray-50 dark:bg-[#1e293b] rounded-2xl border-2 border-dashed border-gray-200 dark:border-gray-700 m-2">
                                                <Icon name="device_hub" size={32} className="text-gray-400 dark:text-gray-500 mb-2" />
                                                <h4 className="font-bold text-gray-700 dark:text-white">A sequência está vazia.</h4>
                                                <p className="text-gray-500 text-sm">Adicione os blocos usando os botões abaixo.</p>
                                            </div>
                                        )}
                                    </div>

                                    {/* Action Bar (Adicionar Blocos) */}
                                    <div className="sticky bottom-0 bg-white/90 dark:bg-[#0b1120]/90 backdrop-blur-md p-3 border-t border-gray-200 dark:border-gray-800 shadow-[0_-10px_30px_rgba(0,0,0,0.05)] rounded-b-2xl flex flex-wrap gap-2 justify-center shrink-0">
                                        <button onClick={() => addSequenceBlock('text')} className="px-3 py-2 bg-primary/10 hover:bg-primary/20 text-primary rounded-lg font-bold text-xs flex items-center gap-1 transition-colors">
                                            <Icon name="chat" size={14} /> + Texto
                                        </button>
                                        <button onClick={() => addSequenceBlock('audio')} className="px-3 py-2 bg-green-500/10 hover:bg-green-500/20 text-green-600 rounded-lg font-bold text-xs flex items-center gap-1 transition-colors">
                                            <Icon name="mic" size={14} /> + Áudio
                                        </button>
                                        <button onClick={() => addSequenceBlock('image')} className="px-3 py-2 bg-orange-400/10 hover:bg-orange-400/20 text-orange-500 rounded-lg font-bold text-xs flex items-center gap-1 transition-colors">
                                            <Icon name="image" size={14} /> + Imagem
                                        </button>
                                        <button onClick={() => addSequenceBlock('video')} className="px-3 py-2 bg-purple-500/10 hover:bg-purple-500/20 text-purple-600 rounded-lg font-bold text-xs flex items-center gap-1 transition-colors">
                                            <Icon name="movie" size={14} /> + Vídeo
                                        </button>
                                        <div className="w-px bg-gray-200 dark:bg-gray-700 mx-1" />
                                        <button onClick={() => addSequenceBlock('delay')} className="px-3 py-2 bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 rounded-lg font-bold text-xs flex items-center gap-1 transition-colors leading-none">
                                            <Icon name="timer" size={14} /> + Delay
                                        </button>
                                    </div>

                                    {/* Footer Actions */}
                                    <div className="pt-4 mt-2 border-t border-gray-100 dark:border-gray-800 flex gap-4 shrink-0 mx-4">
                                        <button onClick={() => setStep(step - 1)}
                                            className="px-6 py-3 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-xl font-bold text-base transition-colors shadow-sm"
                                        >VOLTAR</button>
                                        <button onClick={() => setStep(step + 1)}
                                            className="flex-1 py-3 bg-primary hover:bg-primary-dark text-white rounded-xl font-bold text-base shadow-lg shadow-primary/20 transition-all flex items-center justify-center gap-3"
                                        >PRÓXIMO <Icon name="arrow_forward" /></button>
                                    </div>

                                </div>
                            )}


                            {/* STEP 3: SETTINGS */}
                            {
                                step === 3 && (
                                    <div className="animate-slide-up flex flex-col flex-1 min-h-0">
                                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 flex-1 min-h-0 overflow-y-auto custom-scrollbar">

                                            {/* Scheduling Section */}
                                            <div className="bg-white dark:bg-[#1e293b] p-5 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm">
                                                <div className="flex items-center gap-3 mb-3">
                                                    <div className="w-9 h-9 rounded-lg bg-blue-100 dark:bg-blue-900/30 text-blue-600 flex items-center justify-center">
                                                        <Icon name="calendar_month" size={20} />
                                                    </div>
                                                    <div>
                                                        <h3 className="text-sm font-bold text-gray-800 dark:text-white">
                                                            Agendamento
                                                        </h3>
                                                        <p className="text-xs text-gray-500">
                                                            Data futura para início.
                                                        </p>
                                                    </div>
                                                </div>

                                                <div>
                                                    <input
                                                        type="datetime-local"
                                                        value={options.scheduledAt}
                                                        onChange={(e) => setOptions({ ...options, scheduledAt: e.target.value })}
                                                        className="p-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-[#0b1120] text-gray-800 dark:text-white w-full outline-none focus:ring-2 focus:ring-primary/50 text-sm"
                                                    />
                                                    {options.scheduledAt && (
                                                        <p className="mt-2 text-sm text-blue-500 flex items-center gap-2">
                                                            <Icon name="info" size={16} /> A campanha entrará na fila de agendamentos.
                                                        </p>
                                                    )}
                                                </div>
                                            </div>

                                            <div className="bg-white dark:bg-[#1e293b] p-5 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm">
                                                <div className="flex items-center gap-3 mb-3">
                                                    <div className="w-9 h-9 rounded-lg bg-orange-100 dark:bg-orange-900/30 text-orange-600 flex items-center justify-center">
                                                        <Icon name="speed" size={20} />
                                                    </div>
                                                    <div>
                                                        <h3 className="text-sm font-bold text-gray-800 dark:text-white">
                                                            Velocidade de Envio
                                                        </h3>
                                                        <p className="text-xs text-gray-500">
                                                            Intervalo entre envios.
                                                        </p>
                                                    </div>
                                                </div>

                                                <div>
                                                    <div>
                                                        <div className="flex justify-between mb-2">
                                                            <label className="text-sm font-bold text-gray-700 dark:text-gray-300">
                                                                Delay Aleatório
                                                            </label>
                                                            <span className="font-mono bg-gray-100 dark:bg-gray-800 px-2 py-0.5 rounded-lg text-xs text-gray-600 dark:text-gray-400">
                                                                {options.minDelay / 1000}s - {options.maxDelay / 1000}s
                                                            </span>
                                                        </div>
                                                        <div className="flex gap-4">
                                                            <input
                                                                type="range"
                                                                className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer"
                                                                min="1000"
                                                                max="15000"
                                                                step="1000"
                                                                value={options.minDelay}
                                                                onChange={(e) =>
                                                                    setOptions({
                                                                        ...options,
                                                                        minDelay: parseInt(e.target.value),
                                                                        maxDelay: Math.max(
                                                                            parseInt(e.target.value),
                                                                            options.maxDelay
                                                                        )
                                                                    })
                                                                }
                                                            />
                                                            <input
                                                                type="range"
                                                                className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer"
                                                                min="5000"
                                                                max="30000"
                                                                step="1000"
                                                                value={options.maxDelay}
                                                                onChange={(e) =>
                                                                    setOptions({
                                                                        ...options,
                                                                        maxDelay: parseInt(e.target.value),
                                                                        minDelay: Math.min(
                                                                            parseInt(e.target.value),
                                                                            options.minDelay
                                                                        )
                                                                    })
                                                                }
                                                            />
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="bg-white dark:bg-[#1e293b] p-5 rounded-2xl border border-gray-200 dark:border-gray-700 shadow-sm lg:col-span-2">
                                                <div className="flex items-center gap-3 mb-3">
                                                    <div className="w-9 h-9 rounded-lg bg-teal-100 dark:bg-teal-900/30 text-teal-600 flex items-center justify-center">
                                                        <Icon name="coffee" size={20} />
                                                    </div>
                                                    <div>
                                                        <h3 className="text-sm font-bold text-gray-800 dark:text-white">
                                                            Pausas Longas (Anti-Spam)
                                                        </h3>
                                                        <p className="text-xs text-gray-500">
                                                            Pausa a cada <strong>{options.batchSize}</strong> envios.
                                                        </p>
                                                    </div>
                                                </div>

                                                <div className="grid grid-cols-2 gap-4">
                                                    <div>
                                                        <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">
                                                            Envios por Lote
                                                        </label>
                                                        <input
                                                            type="number"
                                                            value={options.batchSize}
                                                            onChange={(e) => setOptions({ ...options, batchSize: parseInt(e.target.value) })}
                                                            className="w-full p-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-[#0b1120] text-gray-800 dark:text-white outline-none focus:ring-2 focus:ring-primary/50 text-sm"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">
                                                            Tempo de Pausa (ms)
                                                        </label>
                                                        <input
                                                            type="number"
                                                            value={options.batchDelay}
                                                            onChange={(e) => setOptions({ ...options, batchDelay: parseInt(e.target.value) })}
                                                            className="w-full p-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-[#0b1120] text-gray-800 dark:text-white outline-none focus:ring-2 focus:ring-primary/50 text-sm"
                                                        />
                                                    </div>
                                                </div>
                                            </div>
                                        </div>

                                        <div className="pt-3 border-t border-gray-100 dark:border-gray-800 flex gap-4 shrink-0 mt-auto">
                                            <button
                                                onClick={() => setStep(step - 1)}
                                                className="px-6 py-3 bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-xl font-bold text-base transition-colors"
                                            >
                                                VOLTAR
                                            </button>
                                            <button
                                                onClick={handleStartCampaign}
                                                className={`flex-1 py-3 text-white rounded-xl font-bold text-base shadow-lg transition-all flex items-center justify-center gap-3 ${options.scheduledAt ? 'bg-blue-500 hover:bg-blue-600 shadow-blue-500/20' : 'bg-green-500 hover:bg-green-600 shadow-green-500/20'
                                                    }`}
                                            >
                                                <Icon name={options.scheduledAt ? 'event_available' : 'rocket_launch'} />
                                                {options.scheduledAt ? 'AGENDAR CAMPANHA' : 'INICIAR DISPAROS'}
                                            </button>
                                        </div>
                                    </div>
                                )
                            }
                        </>
                    ) : (
                        /* STEP 4: MONITORING */
                        <div className="flex flex-col flex-1 min-h-0 animate-fade-in text-center">
                            {/* Only allow STEP 4 for IMMEDIATE running campaigns */}
                            <div className="flex-1 flex flex-col items-center justify-center">
                                <div className="mb-4">
                                    <div className="w-16 h-16 bg-green-100 dark:bg-green-900/20 text-green-600 rounded-full flex items-center justify-center mx-auto mb-3 relative">
                                        {activeCampaign?.status === 'running' && (
                                            <span className="absolute top-0 right-0 flex h-6 w-6">
                                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
                                                <span className="relative inline-flex rounded-full h-6 w-6 bg-green-500"></span>
                                            </span>
                                        )}
                                        <Icon
                                            name={
                                                activeCampaign?.status === 'completed'
                                                    ? 'check_circle'
                                                    : activeCampaign?.status === 'paused'
                                                        ? 'pause'
                                                        : 'send'
                                            }
                                            size={28}
                                        />
                                    </div>
                                    <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-1">
                                        {activeCampaign?.status === 'running'
                                            ? activeCampaign.waiting
                                                ? `Em espera até ${new Date(activeCampaign.waiting.until).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`
                                                : 'Enviando Campanha...'
                                            : activeCampaign?.status === 'completed'
                                                ? 'Envio Concluído!'
                                                : 'Campanha Pausada'}
                                    </h2>
                                    <p className="text-gray-500">
                                        ID: <span className="font-mono">{activeCampaign?.id}</span>
                                    </p>
                                </div>

                                {/* Stats Grid */}
                                <div className="grid grid-cols-3 gap-4 mb-4 w-full max-w-lg">
                                    <div className="bg-white dark:bg-[#1e293b] p-4 rounded-xl shadow-sm border-b-4 border-blue-500">
                                        <div className="text-2xl font-bold text-gray-800 dark:text-white">
                                            {activeCampaign?.stats.total}
                                        </div>
                                        <div className="text-xs font-bold text-gray-400 uppercase">Total</div>
                                    </div>
                                    <div className="bg-white dark:bg-[#1e293b] p-4 rounded-xl shadow-sm border-b-4 border-green-500">
                                        <div className="text-2xl font-bold text-green-600">
                                            {activeCampaign?.stats.sent}
                                        </div>
                                        <div className="text-xs font-bold text-gray-400 uppercase">Enviados</div>
                                    </div>
                                    <div className="bg-white dark:bg-[#1e293b] p-4 rounded-xl shadow-sm border-b-4 border-red-500">
                                        <div className="text-2xl font-bold text-red-600">
                                            {activeCampaign?.stats.failed}
                                        </div>
                                        <div className="text-xs font-bold text-gray-400 uppercase">Falhas</div>
                                    </div>
                                </div>

                                {/* Progress Bar */}
                                <div className="bg-gray-200 dark:bg-gray-700 rounded-full h-5 overflow-hidden mb-6 relative w-full max-w-lg">
                                    <div
                                        className="h-full bg-gradient-to-r from-blue-500 to-green-500 transition-all duration-500 relative"
                                        style={{
                                            width: `${((activeCampaign?.stats.sent || 0) / (activeCampaign?.stats.total || 1)) * 100}%`
                                        }}
                                    >
                                        <div className="absolute inset-0 bg-white/20 animate-pulse" />
                                    </div>
                                    <div className="absolute inset-0 flex items-center justify-center text-xs font-bold text-white shadow-sm">
                                        {Math.round(
                                            ((activeCampaign?.stats.sent || 0) / (activeCampaign?.stats.total || 1)) * 100
                                        )}
                                        %
                                    </div>
                                </div>

                                {/* Controls */}
                                <div className="flex justify-center gap-4">
                                    {activeCampaign?.status === 'running' ? (
                                        <button
                                            onClick={() => handleControl('pause')}
                                            className="px-8 py-3 bg-yellow-100 hover:bg-yellow-200 text-yellow-700 rounded-xl font-bold transition-colors flex items-center gap-2"
                                        >
                                            <Icon name="pause" /> PAUSAR
                                        </button>
                                    ) : activeCampaign?.status !== 'completed' ? (
                                        <button
                                            onClick={() => handleControl('resume')}
                                            className="px-8 py-3 bg-green-100 hover:bg-green-200 text-green-700 rounded-xl font-bold transition-colors flex items-center gap-2"
                                        >
                                            <Icon name="play_arrow" /> CONTINUAR
                                        </button>
                                    ) : null}

                                    <button
                                        onClick={() => {
                                            if (
                                                confirm(
                                                    'Tem certeza que deseja parar? O progresso será perdido se você sair desta tela.'
                                                )
                                            ) {
                                                handleControl('stop');
                                                setStep(1);
                                                setActiveCampaign(null);
                                            }
                                        }}
                                        className="px-8 py-3 bg-red-100 hover:bg-red-200 text-red-600 rounded-xl font-bold transition-colors flex items-center gap-2"
                                    >
                                        <Icon name={activeCampaign?.status === 'completed' ? 'refresh' : 'stop'} />
                                        {activeCampaign?.status === 'completed' ? 'NOVA CAMPANHA' : 'PARAR'}
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                </div >
            </div >
        </div >
    );
};

export function BulkSender({ session: initialSession }: { session?: Session }) {
    const [sessions, setSessions] = useState<Session[]>([]);
    const [selectedSession, setSelectedSession] = useState<Session | null>(initialSession || null);

    // Carrega sessões via HTTP
    const fetchSessions = useCallback(async () => {
        try {
            const res = await authFetch(getApiUrl('/api/sessions'));
            if (res.ok) {
                const data: Session[] = await res.json();
                setSessions(data);
                if (selectedSession) {
                    const updated = data.find((s) => s.id === selectedSession.id);
                    if (updated) setSelectedSession(updated);
                }
            }
        } catch (e) {
            console.error('Erro ao buscar sessões:', e);
        }
    }, [selectedSession]);

    // Fetch inicial + Polling
    useEffect(() => {
        fetchSessions();
        const interval = setInterval(fetchSessions, 5000);
        return () => clearInterval(interval);
    }, []);

    useSocket({
        events: {
            sessions: (data: Session[]) => {
                setSessions(data);
                if (selectedSession) {
                    const updated = data.find((s) => s.id === selectedSession.id);
                    if (updated) setSelectedSession(updated);
                }
            }
        }
    });

    if (selectedSession) {
        return (
            <ImmersiveLayout title="Central de Disparo" onBack={() => setSelectedSession(null)}>
                <BulkSenderContent session={selectedSession} />
            </ImmersiveLayout>
        );
    }

    return <SessionSelectionScreen sessions={sessions} onSelect={setSelectedSession} />;
}
