import React, { useEffect, useState, useCallback } from 'react';
import { Icon } from '../ui/Icon';
import { useToast } from '../../contexts/ToastContext';
import { authFetch, getApiUrl } from '../../services/api';
import { useSocket } from '../../hooks/useSocket';

// Basic Types
interface BotConfig {
    id?: string;
    name?: string;
    active: boolean;
    apiKey: string;
    provider?: string;
    model?: string;
    systemPrompt: string;
    signature: string;
}

interface SessionStatus {
    connected: boolean;
    qr: string | null;
}

interface Session extends BotConfig {
    status: SessionStatus;
}

export const WhatsAppConfig: React.FC = () => {
    const [sessions, setSessions] = useState<Session[]>([]);
    const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
    const [isConnectedToServer, setIsConnectedToServer] = useState(false);
    const { showToast } = useToast();

    // Estado da sessão atualmente selecionada para edição
    const [currentConfig, setCurrentConfig] = useState<BotConfig | null>(null);

    // Carrega sessões via HTTP (principal, confiável)
    const fetchSessions = useCallback(async () => {
        try {
            const res = await authFetch(getApiUrl('/api/sessions'));
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data: Session[] = await res.json();
            setSessions(data);
            setIsConnectedToServer(true);
            if (data.length > 0 && !selectedSessionId) {
                setSelectedSessionId(data[0].id || null);
            }
        } catch (err: any) {
            console.error('[WhatsAppConfig] Erro ao carregar sessões:', err);
            setIsConnectedToServer(false);
        }
    }, [selectedSessionId]);

    // Fetch inicial + polling periódico
    useEffect(() => {
        fetchSessions();
        const interval = setInterval(fetchSessions, 8000);
        return () => clearInterval(interval);
    }, []);

    useEffect(() => {
        if (selectedSessionId) {
            const session = sessions.find((s) => s.id === selectedSessionId);
            if (session) {
                setCurrentConfig((prev) => {
                    // Se for a primeira vez selecionando essa sessão, pega os dados do servidor completos
                    if (!prev || prev.id !== session.id) {
                        return {
                            id: session.id,
                            name: session.name,
                            active: session.active,
                            apiKey: session.apiKey,
                            systemPrompt: session.systemPrompt,
                            signature: session.signature
                        };
                    }
                    // Se a sessão já estava selecionada, atualiza apenas propriedades não editáveis nesta tela
                    // para evitar que o Polling a cada 8s apague o que o usuário está digitando (nome).
                    return {
                        ...prev,
                        active: session.active
                    };
                });
            }
        } else {
            setCurrentConfig(null);
        }
    }, [selectedSessionId, sessions]);

    // Socket para atualizações em TEMPO REAL (complementar)
    const { emit } = useSocket({
        events: {
            connect: () => setIsConnectedToServer(true),
            disconnect: () => setIsConnectedToServer(false),
            sessions: (initialSessions: Session[]) => {
                setSessions(initialSessions);
                if (initialSessions.length > 0 && !selectedSessionId) {
                    setSelectedSessionId(initialSessions[0].id || null);
                }
            },
            status: ({ sessionId, connected, qr }: { sessionId: string; connected: boolean; qr: string | null }) => {
                setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, status: { connected, qr } } : s)));
            },
            qr: ({ sessionId, url }: { sessionId: string; url: string }) => {
                setSessions((prev) =>
                    prev.map((s) => (s.id === sessionId ? { ...s, status: { ...s.status, qr: url, connected: false } } : s))
                );
            },
            configUpdated: ({ sessionId, config }: { sessionId: string; config: BotConfig }) => {
                setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, ...config } : s)));
            },
            sessionDeleted: (sessionId: string) => {
                setSessions((prev) => prev.filter((s) => s.id !== sessionId));
                if (selectedSessionId === sessionId) setSelectedSessionId(null);
            }
        }
    });

    const handleCreateSession = async () => {
        const newSessionId = `session_${Date.now()}`;
        try {
            const res = await authFetch(getApiUrl('/api/sessions'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: newSessionId })
            });
            if (res.ok) {
                const newConfig = await res.json();
                setSessions((prev) => [...prev, { ...newConfig, status: { connected: false, qr: null } }]);
                setSelectedSessionId(newSessionId);
                showToast('Nova conexão criada!', 'success');
            }
        } catch (e) {
            showToast('Erro ao criar conexão.', 'error');
        }
    };

    const handleDeleteSession = async (sessionId: string) => {
        try {
            await authFetch(getApiUrl(`/api/sessions/${sessionId}`), { method: 'DELETE' });
        } catch (e) {
            console.error(e);
        }
    };

    const handleSaveConfig = () => {
        if (!selectedSessionId || !currentConfig) return;
        // Só o nome: o resto pode ter mudado em outra tela enquanto esta estava aberta.
        emit('updateConfig', { sessionId: selectedSessionId, config: { name: currentConfig.name } });
        showToast('Nome atualizado!', 'success');
    };

    const handleLogout = () => {
        if (!selectedSessionId) return;
        emit('logoutSession', { sessionId: selectedSessionId });
        showToast('Sessão desconectada. Gerando novo QR...', 'info');
    };

    // --- CAROUSEL LOGIC ---
    const carouselRef = React.useRef<HTMLDivElement>(null);
    const scrollCarousel = (direction: 'left' | 'right') => {
        if (carouselRef.current) {
            carouselRef.current.scrollBy({ left: direction === 'left' ? -200 : 200, behavior: 'smooth' });
        }
    };

    const selectedSession = sessions.find((s) => s.id === selectedSessionId);

    return (
        <div className="flex h-full flex-col bg-[#f8fafc] dark:bg-[#0b1120] relative overflow-hidden -m-4 sm:-m-6">
            {/* --- HEADER --- */}
            <div className="flex flex-col md:flex-row items-center justify-between px-8 py-5 bg-white/80 dark:bg-[#1e293b]/80 backdrop-blur-md border-b border-gray-200 dark:border-gray-800 z-10 sticky top-0 shadow-sm gap-4">
                {/* Left: Title */}
                <div className="flex items-center gap-4 self-start md:self-auto">
                    <div className="bg-green-100 dark:bg-green-900/30 p-3 rounded-xl text-green-600 dark:text-green-400 shadow-inner">
                        <Icon name="smartphone" size={28} />
                    </div>
                    <div>
                        <h1 className="text-2xl font-bold text-gray-800 dark:text-white leading-tight">Conexões</h1>
                        <p className="text-sm text-gray-500 font-medium tracking-wide">Gerencie sessões do WhatsApp</p>
                    </div>
                </div>

                {/* Right: Actions + Carousel */}
                <div className="flex items-center gap-6">
                    {/* System Status Label */}
                    <div
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider flex items-center gap-2 border ${isConnectedToServer ? 'bg-green-50 text-green-700 border-green-200' : 'bg-red-50 text-red-700 border-red-200'} mr-4`}
                    >
                        <div
                            className={`w-2 h-2 rounded-full ${isConnectedToServer ? 'bg-green-500 animate-pulse' : 'bg-red-500'}`}
                        />
                        {isConnectedToServer ? 'Sistema Online' : 'Offline'}
                    </div>

                    {/* New Session Button */}
                    <button
                        onClick={handleCreateSession}
                        className="bg-primary hover:bg-green-600 text-white w-10 h-10 rounded-xl flex items-center justify-center font-bold shadow-lg shadow-green-500/20 transition-all active:scale-95"
                        title="Nova Conexão"
                    >
                        <Icon name="add" size={20} />
                    </button>

                    {/* SEPARATOR */}
                    <div className="h-8 w-px bg-gray-200 dark:bg-gray-700 mx-2"></div>

                    {/* BOT CAROUSEL */}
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
                            {sessions.length === 0 ? (
                                <div className="px-4 py-2 text-gray-400 text-xs italic border border-dashed border-gray-300 rounded-lg">
                                    Nenhuma conexão
                                </div>
                            ) : (
                                sessions.map((session) => (
                                    <button
                                        key={session.id}
                                        onClick={() => setSelectedSessionId(session.id || null)}
                                        className={`flex-shrink-0 snap-center flex items-center gap-2 px-3 py-1.5 rounded-lg border transition-all duration-200 min-w-[140px] group ${selectedSessionId === session.id
                                            ? 'bg-primary/10 border-primary shadow-sm ring-1 ring-primary'
                                            : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600 opacity-80 hover:opacity-100'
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
                                        <div className="text-left overflow-hidden flex-1">
                                            <p
                                                className={`text-xs font-bold truncate max-w-[80px] ${selectedSessionId === session.id ? 'text-primary' : 'text-gray-700 dark:text-gray-300'}`}
                                            >
                                                {session.name || 'Bot'}
                                            </p>
                                        </div>
                                        <div
                                            className={`w-1.5 h-1.5 rounded-full ${session.status.connected ? 'bg-green-500 shadow-[0_0_5px_rgba(34,197,94,0.8)]' : 'bg-transparent border border-gray-400'}`}
                                        />

                                        {/* Delete Button (Always Visible) */}
                                        <div
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                handleDeleteSession(session.id!);
                                            }}
                                            className="w-5 h-5 rounded-full bg-gray-100 dark:bg-gray-700 hover:bg-red-100 dark:hover:bg-red-900/40 text-gray-400 dark:text-gray-500 hover:text-red-500 flex items-center justify-center transition-colors absolute top-[-6px] right-[-6px] shadow-sm border border-gray-200 dark:border-gray-600"
                                            title="Excluir"
                                        >
                                            <Icon name="close" size={10} />
                                        </div>
                                    </button>
                                ))
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* --- BODY (Compacted) --- */}
            <div className="flex-1 overflow-hidden p-6 flex flex-col min-h-0">
                {selectedSession && currentConfig ? (
                    <div className="flex-1 bg-white dark:bg-[#1e293b] rounded-3xl shadow-xl border border-gray-100 dark:border-gray-800 overflow-hidden flex flex-col">
                        {/* Toolbar */}
                        <div className="p-4 border-b border-gray-200 dark:border-gray-800 flex justify-between items-center bg-gray-50/50 dark:bg-[#0f172a]/50 shrink-0">
                            <div className="flex items-center gap-4 flex-1">
                                <div className="group relative">
                                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                                        <Icon name="edit" className="text-gray-400 text-xs" />
                                    </div>
                                    <input
                                        type="text"
                                        value={currentConfig.name}
                                        onChange={(e) =>
                                            setCurrentConfig((prev) =>
                                                prev ? { ...prev, name: e.target.value } : null
                                            )
                                        }
                                        onBlur={handleSaveConfig}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                                e.currentTarget.blur();
                                            }
                                        }}
                                        className="pl-8 pr-4 py-1.5 bg-transparent hover:bg-white dark:hover:bg-gray-800 focus:bg-white dark:focus:bg-gray-800 border border-transparent hover:border-gray-200 dark:hover:border-gray-700 focus:border-primary rounded-lg text-base font-bold text-gray-900 dark:text-white transition-all outline-none w-64"
                                    />
                                    <span className="absolute -bottom-4 left-0 text-[10px] text-gray-400 opacity-0 group-hover:opacity-100 transition-opacity">
                                        Clique para editar nome
                                    </span>
                                </div>
                            </div>

                            {selectedSession.status.connected && (
                                <div className="px-3 py-1 bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 rounded-full text-xs font-bold flex items-center gap-1">
                                    <Icon name="check_circle" className="text-sm" /> BOT ATIVO
                                </div>
                            )}
                        </div>

                        {/* Main Content (No Scroll needed ideally) */}
                        <div className="flex-1 p-6 flex items-center justify-center">
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-center w-full max-w-5xl">
                                {/* Left Column: Status info */}
                                <div className="space-y-6">
                                    <div>
                                        <h3 className="text-xl font-bold text-gray-800 dark:text-white mb-1">
                                            Status do Dispositivo
                                        </h3>
                                        <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed">
                                            Mantenha o celular com internet ativa para que o bot permaneça conectado.
                                        </p>
                                    </div>

                                    {/* Status Card (Compact) */}
                                    <div
                                        className={`p-5 rounded-2xl border-l-4 shadow-sm transition-all ${selectedSession.status.connected
                                            ? 'bg-green-50 dark:bg-green-900/10 border-l-green-500 border-green-100 dark:border-green-800/30'
                                            : 'bg-orange-50 dark:bg-orange-900/10 border-l-orange-500 border-orange-100 dark:border-orange-800/30'
                                            }`}
                                    >
                                        <div className="flex items-center gap-4">
                                            <div
                                                className={`p-3 rounded-xl ${selectedSession.status.connected ? 'bg-green-200 dark:bg-green-900/50 text-green-700 dark:text-green-400' : 'bg-orange-200 dark:bg-orange-900/50 text-orange-700 dark:text-orange-400'}`}
                                            >
                                                <Icon
                                                    name={selectedSession.status.connected ? 'link' : 'link_off'}
                                                    className="text-2xl"
                                                />
                                            </div>
                                            <div>
                                                <h4
                                                    className={`text-base font-bold ${selectedSession.status.connected ? 'text-green-800 dark:text-green-300' : 'text-orange-800 dark:text-orange-300'}`}
                                                >
                                                    {selectedSession.status.connected
                                                        ? 'Conexão Estabelecida'
                                                        : 'Aguardando Login'}
                                                </h4>
                                                <p
                                                    className={`text-xs mt-0.5 ${selectedSession.status.connected ? 'text-green-700 dark:text-green-400' : 'text-orange-700 dark:text-orange-400'}`}
                                                >
                                                    {selectedSession.status.connected
                                                        ? 'WhatsApp sincronizado.'
                                                        : 'Escaneie o QR Code para conectar.'}
                                                </p>
                                            </div>
                                        </div>

                                        <div className="mt-4 pt-4 border-t border-green-200/50 dark:border-green-800/30 flex justify-end gap-3">
                                            {selectedSession.status.connected && (
                                                <button
                                                    onClick={handleLogout}
                                                    className="text-amber-600 dark:text-amber-400 text-xs font-bold hover:bg-amber-50 dark:hover:bg-amber-900/20 px-3 py-1.5 rounded-lg transition-colors flex items-center gap-2"
                                                >
                                                    <Icon name="logout" size={14} /> Desconectar
                                                </button>
                                            )}

                                            <button
                                                onClick={() => {
                                                    if (
                                                        confirm(
                                                            'Tem certeza que deseja excluir esta conexão permanentemente?'
                                                        )
                                                    ) {
                                                        handleDeleteSession(selectedSession.id!);
                                                    }
                                                }}
                                                className="text-red-600 dark:text-red-400 text-xs font-bold hover:bg-red-50 dark:hover:bg-red-900/20 px-3 py-1.5 rounded-lg transition-colors flex items-center gap-2"
                                            >
                                                <Icon name="delete" size={14} /> Excluir Conexão
                                            </button>
                                        </div>
                                    </div>
                                </div>

                                {/* Right Column: QR Code */}
                                <div className="flex flex-col items-center justify-center p-6 bg-gray-50 dark:bg-[#0b1120] rounded-3xl border border-gray-100 dark:border-gray-800 min-h-[320px] shadow-inner relative overflow-hidden">
                                    {selectedSession.status.connected ? (
                                        <div className="text-center animate-fade-in-up relative z-10">
                                            <div className="w-24 h-24 bg-green-500 text-white rounded-full flex items-center justify-center shadow-2xl shadow-green-500/30 mx-auto mb-4 animate-bounce-slow">
                                                <Icon name="check" className="text-4xl" />
                                            </div>
                                            <h3 className="text-xl font-bold text-gray-800 dark:text-white mb-1">
                                                Tudo Certo!
                                            </h3>
                                            <p className="text-sm text-gray-500 max-w-xs mx-auto">
                                                Bot rodando perfeitamente.
                                            </p>
                                        </div>
                                    ) : selectedSession.status.qr ? (
                                        <div className="text-center animate-fade-in relative z-10">
                                            <div className="bg-white p-2 rounded-xl shadow-lg inline-block mb-4 relative group">
                                                <img
                                                    src={selectedSession.status.qr}
                                                    alt="QR Code"
                                                    className="w-56 h-56 object-contain mix-blend-multiply dark:mix-blend-normal"
                                                />
                                                <div className="absolute inset-0 border-4 border-primary/30 rounded-lg animate-pulse pointer-events-none"></div>
                                            </div>
                                            <p className="text-xs font-bold text-primary flex items-center justify-center gap-2 uppercase tracking-wide">
                                                <Icon name="qr_code_scanner" size={16} /> Escaneie Agora
                                            </p>
                                        </div>
                                    ) : (
                                        <div className="text-center text-gray-400 relative z-10">
                                            <Icon name="sync" className="text-4xl animate-spin mb-3 text-primary/50" />
                                            <p className="text-sm">Gerando código...</p>
                                            <button
                                                onClick={() => emit('refreshSession', { sessionId: selectedSession.id })}
                                                className="mt-3 text-xs font-bold text-primary hover:underline"
                                            >
                                                Demorando? Gerar de novo
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                ) : (
                    <div className="flex flex-col items-center justify-center h-full text-gray-400 animate-pulse">
                        <Icon name="touch_app" size={48} className="mb-4 opacity-30" />
                        <p>Selecione um bot acima ou crie um novo para começar.</p>
                    </div>
                )}
            </div>
        </div>
    );
};
