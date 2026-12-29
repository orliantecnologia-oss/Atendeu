import React, { useState, useEffect, useCallback } from 'react';
import { Icon } from '../ui/Icon';
import { useSocket } from '../../hooks/useSocket';
import { authFetch, getApiUrl } from '../../services/api';

interface Session {
    id: string;
    name: string;
    status: {
        connected: boolean;
        qr: string | null;
    };
    config: any;
}

interface BotFeatureLayoutProps {
    title: string;
    icon: string;
    description: string;
    // Função que renderiza o conteúdo da direita baseado na sessão selecionada
    children: (selectedSession: Session | null) => React.ReactNode;
}

export const BotFeatureLayout: React.FC<BotFeatureLayoutProps> = ({ title, icon, description, children }) => {
    const [sessions, setSessions] = useState<Session[]>([]);
    const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    // Carrega sessões via HTTP (principal, confiável)
    const fetchSessions = useCallback(async () => {
        try {
            const res = await authFetch(getApiUrl('/api/sessions'));
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const data: Session[] = await res.json();
            setSessions(data);
            setLoading(false);
            setError(null);
            if (data.length > 0 && !selectedSessionId) {
                setSelectedSessionId(data[0].id);
            }
        } catch (err: any) {
            console.error('[BotFeatureLayout] Erro ao carregar sessões:', err);
            setError('Não foi possível conectar ao servidor.');
            setLoading(false);
        }
    }, [selectedSessionId]);

    // Fetch inicial + retry periódico se falhar
    useEffect(() => {
        fetchSessions();
        const interval = setInterval(fetchSessions, 10000); // Refresh a cada 10s
        return () => clearInterval(interval);
    }, []);

    // Socket para atualizações em TEMPO REAL (complementar)
    useSocket({
        events: {
            sessions: (data: Session[]) => {
                setSessions(data);
                setLoading(false);
                setError(null);
                if (data.length > 0 && !selectedSessionId) {
                    setSelectedSessionId(data[0].id);
                }
            },
            configUpdated: ({ sessionId, config }: any) => {
                setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, ...config } : s)));
            }
        }
    });

    const selectedSession = sessions.find((s) => s.id === selectedSessionId) || null;

    return (
        <div className="max-w-7xl mx-auto h-full flex flex-col animate-fade-in">
            {/* Header */}
            <div className="mb-6 flex-shrink-0">
                <h1 className="text-2xl font-bold text-text-color dark:text-dark-text-color flex items-center gap-3">
                    <div className="p-2 rounded-xl bg-primary/10 text-primary">
                        <Icon name={icon} />
                    </div>
                    {title}
                </h1>
                <p className="text-text-secondary dark:text-dark-text-secondary dark:text-dark-text-secondary mt-1 ml-14">
                    {description}
                </p>
            </div>

            {/* Main Content - Two Columns */}
            <div className="flex-1 flex gap-6 min-h-0">
                {/* Left Column: Session List */}
                <div className="w-80 flex-shrink-0 flex flex-col bg-card-bg dark:bg-dark-card-bg border border-border-color dark:border-dark-border-color rounded-2xl overflow-hidden shadow-sm">
                    <div className="p-4 border-b border-border-color dark:border-dark-border-color bg-secondary/30 dark:bg-dark-secondary/30">
                        <h3 className="font-semibold text-text-color dark:text-dark-text-color flex items-center gap-2">
                            <Icon name="dns" className="text-primary" />
                            Seus Bots
                        </h3>
                    </div>

                    <div className="flex-1 overflow-y-auto p-2 space-y-2 custom-scrollbar">
                        {loading ? (
                            <div className="p-4 text-center text-text-secondary dark:text-dark-text-secondary">
                                Carregando...
                            </div>
                        ) : error ? (
                            <div className="p-6 text-center text-text-secondary dark:text-dark-text-secondary">
                                <Icon name="cloud_off" className="text-4xl text-red-400 mb-2" />
                                <p className="text-sm text-red-500 mb-3">{error}</p>
                                <button
                                    onClick={fetchSessions}
                                    className="px-4 py-2 bg-primary/10 text-primary rounded-lg text-sm font-medium hover:bg-primary/20 transition-colors"
                                >
                                    Tentar Novamente
                                </button>
                            </div>
                        ) : sessions.length === 0 ? (
                            <div className="p-8 text-center text-text-secondary dark:text-dark-text-secondary">
                                <p className="text-sm">Nenhum bot criado.</p>
                                <p className="text-xs mt-2">Vá em "Conexões" para adicionar.</p>
                            </div>
                        ) : (
                            sessions.map((session) => (
                                <button
                                    key={session.id}
                                    onClick={() => setSelectedSessionId(session.id)}
                                    className={`w-full text-left p-3 rounded-xl transition-all duration-200 border ${selectedSessionId === session.id
                                        ? 'bg-primary/5 border-primary ring-1 ring-primary'
                                        : 'bg-transparent border-transparent hover:bg-secondary dark:hover:bg-dark-secondary'
                                        }`}
                                >
                                    <div className="flex items-center justify-between mb-1">
                                        <span
                                            className={`font-medium ${selectedSessionId === session.id ? 'text-primary' : 'text-text-color dark:text-dark-text-color'}`}
                                        >
                                            {session.name || 'Bot sem nome'}
                                        </span>
                                        <div
                                            className={`w-2 h-2 rounded-full ${session.status.connected ? 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.6)]' : 'bg-red-500'}`}
                                        />
                                    </div>
                                    <div className="text-xs text-text-secondary dark:text-dark-text-secondary truncate">
                                        {session.id}
                                    </div>
                                </button>
                            ))
                        )}
                    </div>
                </div>

                {/* Right Column: Feature Content */}
                <div className="flex-1 bg-card-bg dark:bg-dark-card-bg border border-border-color dark:border-dark-border-color rounded-2xl p-6 shadow-sm overflow-y-auto custom-scrollbar relative">
                    {selectedSession ? (
                        children(selectedSession)
                    ) : (
                        <div className="absolute inset-0 flex flex-col items-center justify-center text-text-secondary dark:text-dark-text-secondary dark:text-dark-text-secondary opacity-60">
                            <Icon name="touch_app" className="text-6xl mb-4 text-primary/40" />
                            <p className="text-lg">Selecione um bot ao lado para configurar.</p>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
