import React, { useState, useEffect, useCallback } from 'react';
import { authFetch, getApiUrl } from '../../services/api';
import { useSocket } from '../../hooks/useSocket';
import { Icon } from '../ui/Icon';

interface Session {
    id: string;
    name: string;
    status: { connected: boolean; qr: string | null };
    config: Record<string, unknown>;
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
    messageConfig: Record<string, unknown>;
    options: Record<string, unknown>;
    scheduledAt?: string;
    audience: Array<Record<string, unknown>>;
}

// --- Campaign Content (when session is selected) ---
const ScheduledCampaignsContent: React.FC<{ session: Session }> = ({ session }) => {
    const [campaigns, setCampaigns] = useState<Campaign[]>([]);
    const [loading, setLoading] = useState(true);
    const [timers, setTimers] = useState<Record<string, string>>({});

    const fetchCampaigns = useCallback(async () => {
        try {
            const res = await authFetch(getApiUrl(`/api/sessions/${session.id}/broadcasts`));
            if (res.ok) {
                const data = await res.json();
                const scheduled = data.filter((c: Campaign) =>
                    c.status === 'scheduled' ||
                    (c.scheduledAt && new Date(c.scheduledAt).getTime() > Date.now())
                );
                setCampaigns(scheduled);
            }
        } catch (e) {
            console.error('Erro ao buscar campanhas:', e);
        } finally {
            setLoading(false);
        }
    }, [session.id]);

    // Fetch on mount + listen for real-time updates
    useEffect(() => {
        fetchCampaigns();
    }, [fetchCampaigns]);

    useSocket({
        events: {
            broadcastUpdate: () => fetchCampaigns(),
            broadcastCompleted: () => fetchCampaigns()
        }
    });

    // Countdown timers (only when there are campaigns)
    useEffect(() => {
        if (campaigns.length === 0) return;

        const timerInterval = setInterval(() => {
            const now = Date.now();
            const newTimers: Record<string, string> = {};

            campaigns.forEach(c => {
                if (!c.scheduledAt) return;
                const target = new Date(c.scheduledAt).getTime();
                const diff = target - now;

                if (diff > 0) {
                    const days = Math.floor(diff / 86400000);
                    const hours = Math.floor((diff % 86400000) / 3600000);
                    const minutes = Math.floor((diff % 3600000) / 60000);
                    const seconds = Math.floor((diff % 60000) / 1000);
                    newTimers[c.id] = days > 0
                        ? `${days}d ${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`
                        : `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
                } else {
                    newTimers[c.id] = 'Iniciando...';
                }
            });
            setTimers(newTimers);
        }, 1000);

        return () => clearInterval(timerInterval);
    }, [campaigns]);

    const handleCancel = async (id: string) => {
        if (!confirm('Deseja realmente cancelar este disparo agendado?')) return;
        try {
            await authFetch(getApiUrl(`/api/sessions/${session.id}/broadcast/${id}/control`), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'stop' })
            });
            fetchCampaigns();
        } catch {
            alert('Erro ao cancelar');
        }
    };

    return (
        <div className="flex flex-col h-full">
            {/* Header */}
            <div className="mb-6">
                <h1 className="text-2xl font-bold text-gray-800 dark:text-white flex items-center gap-3">
                    <div className="p-2.5 bg-blue-100 dark:bg-blue-900/30 rounded-xl text-blue-600">
                        <Icon name="event" size={24} />
                    </div>
                    Disparos Agendados
                </h1>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 ml-14">
                    Gerencie seus disparos em massa programados • <span className="font-bold text-gray-600 dark:text-gray-300">{session.name}</span>
                </p>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto custom-scrollbar">
                {loading ? (
                    <div className="flex flex-col items-center justify-center mt-20 gap-3">
                        <div className="w-12 h-12 rounded-full border-4 border-blue-500 border-t-transparent animate-spin" />
                        <p className="text-sm text-gray-400">Carregando agendamentos...</p>
                    </div>
                ) : campaigns.length === 0 ? (
                    <div className="text-center mt-16 p-10 bg-white dark:bg-[#1e293b] rounded-3xl border border-dashed border-gray-200 dark:border-gray-700 max-w-lg mx-auto">
                        <div className="w-20 h-20 bg-gray-50 dark:bg-[#0b1120] rounded-full flex items-center justify-center mx-auto mb-4 text-gray-300">
                            <Icon name="event_busy" size={40} />
                        </div>
                        <h3 className="text-lg font-bold text-gray-800 dark:text-white mb-2">
                            Nenhum disparo agendado
                        </h3>
                        <p className="text-sm text-gray-500 max-w-xs mx-auto">
                            Crie novos disparos agendados no menu <span className="font-bold text-primary">"Disparo em Massa"</span>.
                        </p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
                        {campaigns.map(camp => (
                            <div key={camp.id} className="bg-white dark:bg-[#1e293b] rounded-2xl p-5 shadow-lg border border-gray-100 dark:border-gray-700 relative overflow-hidden group hover:border-blue-500/30 hover:shadow-xl transition-all">
                                {/* Background Timer Decoration */}
                                <div className="absolute top-0 right-0 p-3 opacity-5 font-black text-5xl text-gray-300 dark:text-gray-700 select-none pointer-events-none">
                                    {timers[camp.id]?.split(':')[0] || '00'}
                                </div>

                                <div className="relative z-10">
                                    {/* Status + Actions */}
                                    <div className="flex justify-between items-center mb-4">
                                        <div className="bg-blue-50 dark:bg-blue-900/20 text-blue-600 px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5">
                                            <div className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-pulse" />
                                            Agendado
                                        </div>
                                        <button
                                            onClick={() => handleCancel(camp.id)}
                                            className="text-gray-300 hover:text-red-500 transition-colors p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg opacity-0 group-hover:opacity-100"
                                            title="Cancelar Agendamento"
                                        >
                                            <Icon name="delete" size={18} />
                                        </button>
                                    </div>

                                    {/* Recipients */}
                                    <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300 mb-4">
                                        <Icon name="groups" size={16} className="text-gray-400" />
                                        <span className="font-bold">{camp.stats?.total || camp.audience?.length || 0}</span>
                                        <span className="text-gray-400">destinatários</span>
                                    </div>

                                    {/* Countdown */}
                                    <div className="bg-gradient-to-br from-gray-50 to-blue-50/30 dark:from-[#0b1120] dark:to-blue-900/5 rounded-xl p-4 border border-gray-200/60 dark:border-gray-700 text-center">
                                        <div className="text-[10px] text-gray-400 uppercase font-bold tracking-wider mb-1">Tempo Restante</div>
                                        <div className="text-2xl font-black text-blue-600 dark:text-blue-400 font-mono tracking-tight">
                                            {timers[camp.id] || '--:--:--'}
                                        </div>
                                        {camp.scheduledAt && (
                                            <div className="text-[10px] text-gray-400 mt-2 flex items-center justify-center gap-1">
                                                <Icon name="schedule" size={11} />
                                                {new Date(camp.scheduledAt).toLocaleString('pt-BR')}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
};

// --- Main Component (session selection) ---
export const ScheduledCampaigns: React.FC = () => {
    const [sessions, setSessions] = useState<Session[]>([]);
    const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);

    const fetchSessions = async () => {
        try {
            const res = await authFetch(getApiUrl('/api/sessions'));
            if (res.ok) {
                const data: Session[] = await res.json();
                setSessions(data);
                // Auto-select first connected bot if none selected
                if (!selectedSessionId && data.some((s) => s.status.connected)) {
                    const first = data.find((s) => s.status.connected);
                    if (first) setSelectedSessionId(first.id);
                }
            }
        } catch (error) {
            console.error('Error loading sessions:', error);
        }
    };

    useEffect(() => {
        fetchSessions();
        const interval = setInterval(fetchSessions, 10000);
        return () => clearInterval(interval);
    }, [selectedSessionId]); // Re-run if selectedSessionId changes to ensure sync? Actually no, dependencies should be empty or careful.

    useSocket({
        events: {
            sessions: (data: Session[]) => {
                setSessions(data);
                if (!selectedSessionId && data.some((s) => s.status.connected)) {
                    const first = data.find((s) => s.status.connected);
                    if (first) setSelectedSessionId(first.id);
                }
            },
            configUpdated: ({ sessionId, config }: any) => {
                setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, ...config } : s)));
            }
        }
    });

    if (!selectedSessionId) {
        return (
            <div className="flex items-center justify-center h-full text-center p-8">
                <div>
                    <div className="w-20 h-20 bg-blue-50 dark:bg-blue-900/20 rounded-full flex items-center justify-center mx-auto mb-4">
                        <Icon name="event" size={36} className="text-blue-500" />
                    </div>
                    <h2 className="text-lg font-bold text-gray-700 dark:text-gray-200 mb-1">Selecione uma conexão</h2>
                    <p className="text-sm text-gray-400 mb-6">Para ver seus disparos agendados</p>
                    <div className="flex flex-wrap gap-3 justify-center">
                        {sessions.length === 0 ? (
                            <p className="text-sm text-gray-400">Carregando conexões...</p>
                        ) : sessions.map(s => (
                            <button
                                key={s.id}
                                onClick={() => setSelectedSessionId(s.id)}
                                disabled={!s.status.connected}
                                className={`flex items-center gap-2 px-5 py-3 rounded-xl border-2 transition-all text-sm font-bold ${s.status.connected
                                    ? 'bg-white dark:bg-[#1e293b] border-gray-200 dark:border-gray-700 hover:border-blue-500 hover:shadow-lg hover:-translate-y-0.5 text-gray-700 dark:text-white'
                                    : 'bg-gray-100 dark:bg-gray-800 opacity-40 cursor-not-allowed border-transparent text-gray-400'
                                    }`}
                            >
                                <div className={`w-2.5 h-2.5 rounded-full ${s.status.connected ? 'bg-green-500' : 'bg-red-400'}`} />
                                {s.name || s.id}
                            </button>
                        ))}
                    </div>
                </div>
            </div>
        );
    }

    const session = sessions.find(s => s.id === selectedSessionId);
    if (!session) return null;

    return <ScheduledCampaignsContent session={session} />;
};
