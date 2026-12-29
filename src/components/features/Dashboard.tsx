import React, { useState, useEffect, useRef } from 'react';
import { useSocket } from '../../hooks/useSocket';
import { authFetch, getApiUrl } from '../../services/api';
import { usePreferences } from '../../hooks/usePreferences';
import { MODULE_CONFIGS, ActivityModule } from '../../utils/modules';
import { Icon } from '../ui/Icon';
import {
    AreaChart,
    Area,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
    PieChart,
    Pie,
    Cell
} from 'recharts';

interface DashboardStats {
    kpis: {
        totalLeads: number;
        activeNegotiations: number;
        salesClosed: number;
        totalMessagesEstimate: number;
    };
    funnel: {
        new: number;
        interested: number;
        negotiation: number;
        closed: number;
    };
    activityChart: Array<{ name: string; msgs: number }>;
    // Module-specific stats (may come from API)
    orders?: {
        today: number;
        pending: number;
        revenue: number;
        avgDeliveryTime: number;
    };
    appointments?: {
        today: number;
        upcoming: number;
        cancelled: number;
        completionRate: number;
    };
}

interface Session {
    id: string;
    name: string;
    status: {
        connected: boolean;
        qr: string | null;
    };
    config: any;
}

interface Task {
    id: string;
    title: string;
    due_date: number;
    status: string;
}

// Module-specific KPI configurations
const MODULE_KPIS: Record<ActivityModule, Array<{
    key: string;
    title: string;
    icon: string;
    gradFrom: string;
    gradTo: string;
    getValue: (stats: DashboardStats) => number | string;
    getTrend: (stats: DashboardStats) => string;
}>> = {
    default: [
        { key: 'leads', title: 'Total de Leads', icon: 'groups', gradFrom: 'from-blue-500', gradTo: 'to-indigo-600', getValue: s => s.kpis.totalLeads, getTrend: () => 'Base total de leads' },
        { key: 'negotiations', title: 'Em Negociação', icon: 'handshake', gradFrom: 'from-amber-400', gradTo: 'to-orange-500', getValue: s => s.kpis.activeNegotiations, getTrend: () => 'Oportunidades ativas' },
        { key: 'sales', title: 'Vendas Fechadas', icon: 'verified', gradFrom: 'from-emerald-400', gradTo: 'to-green-600', getValue: s => s.kpis.salesClosed, getTrend: () => 'Conversão realizada' },
        { key: 'messages', title: 'Interações', icon: 'chat_bubble', gradFrom: 'from-cyan-500', gradTo: 'to-teal-600', getValue: s => s.kpis.totalMessagesEstimate, getTrend: () => 'Mensagens trocadas' }
    ],
    agenda: [
        { key: 'today', title: 'Consultas Hoje', icon: 'event_available', gradFrom: 'from-indigo-500', gradTo: 'to-blue-600', getValue: s => s.appointments?.today ?? 0, getTrend: () => 'Agendamentos do dia' },
        { key: 'upcoming', title: 'Próximos 7 dias', icon: 'calendar_month', gradFrom: 'from-emerald-400', gradTo: 'to-green-600', getValue: s => s.appointments?.upcoming ?? 0, getTrend: () => 'Agenda futura' },
        { key: 'cancelled', title: 'Cancelamentos', icon: 'event_busy', gradFrom: 'from-red-400', gradTo: 'to-rose-600', getValue: s => s.appointments?.cancelled ?? 0, getTrend: () => 'Taxa de cancelamento' },
        { key: 'completion', title: 'Taxa Conclusão', icon: 'task_alt', gradFrom: 'from-amber-400', gradTo: 'to-orange-500', getValue: s => `${s.appointments?.completionRate ?? 0}%`, getTrend: () => 'Consultas concluídas' }
    ],
    delivery: [
        { key: 'orders', title: 'Pedidos Hoje', icon: 'shopping_bag', gradFrom: 'from-orange-500', gradTo: 'to-red-500', getValue: s => s.orders?.today ?? 0, getTrend: () => 'Pedidos do dia' },
        { key: 'pending', title: 'Pendentes', icon: 'pending_actions', gradFrom: 'from-amber-400', gradTo: 'to-yellow-500', getValue: s => s.orders?.pending ?? 0, getTrend: () => 'Aguardando ação' },
        { key: 'revenue', title: 'Faturamento', icon: 'payments', gradFrom: 'from-emerald-400', gradTo: 'to-green-600', getValue: s => `R$ ${(s.orders?.revenue ?? 0).toFixed(0)}`, getTrend: () => 'Receita do dia' },
        { key: 'avgTime', title: 'Tempo Médio', icon: 'timer', gradFrom: 'from-cyan-500', gradTo: 'to-blue-600', getValue: s => `${s.orders?.avgDeliveryTime ?? 0}min`, getTrend: () => 'Entrega média' }
    ],
    sales: [
        { key: 'leads', title: 'Novos Leads', icon: 'person_add', gradFrom: 'from-blue-500', gradTo: 'to-indigo-600', getValue: s => s.funnel?.new || 0, getTrend: () => 'Captados recentemente' },
        { key: 'interested', title: 'Interessados', icon: 'star', gradFrom: 'from-amber-400', gradTo: 'to-orange-500', getValue: s => s.funnel?.interested || 0, getTrend: () => 'Demonstraram interesse' },
        { key: 'negotiation', title: 'Em Negociação', icon: 'handshake', gradFrom: 'from-violet-500', gradTo: 'to-purple-600', getValue: s => s.funnel?.negotiation || 0, getTrend: () => 'Pipeline ativo' },
        { key: 'closed', title: 'Convertidos', icon: 'verified', gradFrom: 'from-emerald-400', gradTo: 'to-green-600', getValue: s => s.funnel?.closed || 0, getTrend: () => 'Vendas fechadas' }
    ]
};

const MODULE_TITLES: Record<ActivityModule, { title: string; subtitle: string }> = {
    default: { title: 'Dashboard', subtitle: 'Visão Geral & Performance' },
    agenda: { title: 'Painel Agenda', subtitle: 'Consultas & Agendamentos' },
    delivery: { title: 'Painel Delivery', subtitle: 'Pedidos & Entregas' },
    sales: { title: 'Painel Vendas', subtitle: 'Captação & Conversão' }
};

export const Dashboard: React.FC = () => {
    const [sessions, setSessions] = useState<Session[]>([]);
    const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
    const [stats, setStats] = useState<DashboardStats | null>(null);
    const [tasks, setTasks] = useState<Task[]>([]);
    const [loadingStats, setLoadingStats] = useState(false);
    const [range, setRange] = useState('30d');
    const { preferences } = usePreferences();

    const activeModule = ((preferences as any).activeModule || 'default') as ActivityModule;
    const moduleConfig = MODULE_CONFIGS[activeModule];
    const kpis = MODULE_KPIS[activeModule];
    const titles = MODULE_TITLES[activeModule];

    // Carrega sessões via HTTP
    const fetchSessions = async () => {
        try {
            const res = await authFetch(getApiUrl('/api/sessions'));
            if (res.ok) {
                const data: Session[] = await res.json();
                setSessions(data);
                if (data.length > 0 && !selectedSessionId) {
                    setSelectedSessionId(data[0].id);
                }
            }
        } catch (e) {
            console.error('Erro ao buscar sessões:', e);
        }
    };

    useEffect(() => {
        fetchSessions();
        const interval = setInterval(fetchSessions, 10000);
        return () => clearInterval(interval);
    }, []);

    useSocket({
        events: {
            sessions: (data: Session[]) => {
                setSessions(data);
                if (data.length > 0 && !selectedSessionId) {
                    setSelectedSessionId(data[0].id);
                }
            },
            configUpdated: ({ sessionId, config }: any) => {
                setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, ...config } : s)));
            }
        }
    });

    useEffect(() => {
        const fetchStats = async () => {
            if (!selectedSessionId) return;
            try {
                const res = await authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/stats?range=${range}`));
                if (res.ok) {
                    const data = await res.json();
                    setStats(data);
                }
            } catch (error) {
                console.error('Erro ao buscar stats:', error);
            } finally {
                setLoadingStats(false);
            }
        };

        const fetchTasks = async () => {
            if (!selectedSessionId) return;
            try {
                const res = await authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/tasks`));
                if (res.ok) {
                    const data = await res.json();
                    setTasks(data);
                }
            } catch (e) {
                console.error('Erro ao buscar tarefas:', e);
            }
        };

        if (selectedSessionId) {
            setLoadingStats(true);
            fetchStats();
            fetchTasks();
        }

        const interval = setInterval(() => {
            if (selectedSessionId) {
                fetchStats();
                fetchTasks();
            }
        }, 10000);

        return () => clearInterval(interval);
    }, [selectedSessionId, range]);

    const completeTask = async (id: string) => {
        try {
            await authFetch(getApiUrl(`/api/tasks/${id}/complete`), { method: 'POST' });
            setTasks(prev => prev.filter(t => t.id !== id));
        } catch (e) {
            console.error('Erro ao concluir tarefa:', e);
        }
    };

    const carouselRef = useRef<HTMLDivElement>(null);
    const scrollCarousel = (direction: 'left' | 'right') => {
        if (carouselRef.current) {
            carouselRef.current.scrollBy({
                left: direction === 'left' ? -200 : 200,
                behavior: 'smooth'
            });
        }
    };

    const COLORS = ['#3B82F6', '#F59E0B', '#8B5CF6', '#10B981'];

    const funnelData = stats && stats.funnel
        ? [
            { name: 'Novos', value: stats.funnel.new || 0 },
            { name: 'Interessados', value: stats.funnel.interested || 0 },
            { name: 'Negociação', value: stats.funnel.negotiation || 0 },
            { name: 'Fechados', value: stats.funnel.closed || 0 }
        ]
        : [];

    return (
        <div className="flex h-full flex-col bg-[#f8fafc] dark:bg-[#0b1120] relative overflow-hidden -m-4 sm:-m-6">
            {/* HEADER */}
            <div className="flex flex-col md:flex-row items-center justify-between px-8 py-5 bg-white/80 dark:bg-[#1e293b]/80 backdrop-blur-md border-b border-gray-200 dark:border-gray-800 z-10 sticky top-0 shadow-sm gap-4">
                <div className="flex items-center gap-4 self-start md:self-auto">
                    <div
                        className="p-3 rounded-xl shadow-inner"
                        style={{ backgroundColor: moduleConfig.color + '18', color: moduleConfig.color }}
                    >
                        <Icon name={moduleConfig.icon} size={28} />
                    </div>
                    <div>
                        <h1 className="text-2xl font-bold text-gray-800 dark:text-white leading-tight">{titles.title}</h1>
                        <p className="text-sm text-gray-500 font-medium tracking-wide">{titles.subtitle}</p>
                    </div>
                </div>

                {/* BOT CAROUSEL */}
                <div className="relative group/carousel w-full md:w-auto overflow-hidden">
                    {sessions.length > 3 && (
                        <>
                            <button onClick={() => scrollCarousel('left')} className="absolute left-0 top-1/2 -translate-y-1/2 z-10 p-1.5 bg-white dark:bg-gray-800 rounded-full shadow-lg border border-gray-100 dark:border-gray-700 text-gray-500 hover:text-primary transition-all opacity-0 group-hover/carousel:opacity-100 -ml-2">
                                <Icon name="chevron_left" size={20} />
                            </button>
                            <button onClick={() => scrollCarousel('right')} className="absolute right-0 top-1/2 -translate-y-1/2 z-10 p-1.5 bg-white dark:bg-gray-800 rounded-full shadow-lg border border-gray-100 dark:border-gray-700 text-gray-500 hover:text-primary transition-all opacity-0 group-hover/carousel:opacity-100 -mr-2">
                                <Icon name="chevron_right" size={20} />
                            </button>
                        </>
                    )}

                    <div ref={carouselRef} className="flex gap-3 overflow-x-auto scrollbar-none snap-x snap-mandatory max-w-full md:max-w-[500px] px-2 py-1">
                        {sessions.length === 0 ? (
                            <div className="px-4 py-2 text-gray-400 text-sm italic">Nenhum bot conectado</div>
                        ) : (
                            sessions.map((session) => (
                                <button
                                    key={session.id}
                                    onClick={() => setSelectedSessionId(session.id)}
                                    className={`flex-shrink-0 snap-center flex items-center gap-3 px-4 py-2 rounded-xl border transition-all duration-200 min-w-[160px] ${selectedSessionId === session.id
                                        ? 'bg-primary/10 border-primary shadow-lg shadow-primary/10 ring-1 ring-primary'
                                        : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600 opacity-70 hover:opacity-100'
                                        }`}
                                >
                                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm font-bold shadow-sm ${selectedSessionId === session.id ? 'bg-primary text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-500'}`}>
                                        {session.name?.[0]?.toUpperCase() || 'B'}
                                    </div>
                                    <div className="text-left overflow-hidden">
                                        <p className={`text-sm font-bold truncate max-w-[100px] ${selectedSessionId === session.id ? 'text-primary' : 'text-gray-700 dark:text-gray-300'}`}>
                                            {session.name || 'Bot'}
                                        </p>
                                        <div className="flex items-center gap-1">
                                            <div className={`w-1.5 h-1.5 rounded-full ${session.status.connected ? 'bg-green-500 animate-pulse' : 'bg-red-500'}`} />
                                            <span className="text-[10px] text-gray-400">{session.status.connected ? 'ON' : 'OFF'}</span>
                                        </div>
                                    </div>
                                </button>
                            ))
                        )}
                    </div>
                </div>
            </div>

            {/* MAIN CONTENT */}
            <div className="flex-1 p-6 flex flex-col min-h-0 overflow-y-auto">
                {!selectedSessionId ? (
                    <div className="flex flex-col items-center justify-center h-full text-gray-400">
                        <Icon name="touch_app" size={48} className="mb-4 opacity-30" />
                        <p>Selecione um bot acima para ver os dados.</p>
                    </div>
                ) : loadingStats || !stats ? (
                    <div className="flex flex-col items-center justify-center h-full text-gray-400 gap-4 animate-pulse">
                        <div className="w-16 h-16 rounded-full border-4 border-primary border-t-transparent animate-spin" />
                        <p>Sincronizando métricas...</p>
                    </div>
                ) : (
                    <div className="flex-1 flex flex-col gap-6 w-full max-w-[1920px] mx-auto min-h-0">
                        {/* ADAPTIVE KPI CARDS */}
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 flex-shrink-0">
                            {kpis.map((kpi) => (
                                <KpiCard
                                    key={kpi.key}
                                    title={kpi.title}
                                    value={kpi.getValue(stats)}
                                    icon={kpi.icon}
                                    trend={kpi.getTrend(stats)}
                                    gradFrom={kpi.gradFrom}
                                    gradTo={kpi.gradTo}
                                />
                            ))}
                        </div>

                        {/* CHARTS */}
                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 flex-1 min-h-[340px]">
                            {/* Activity Chart */}
                            <div className="lg:col-span-2 bg-white dark:bg-[#1e293b] rounded-3xl p-6 shadow-lg border border-gray-100 dark:border-gray-800 flex flex-col relative overflow-hidden">
                                <div className="flex justify-between items-center mb-4 flex-shrink-0">
                                    <div>
                                        <h3 className="font-bold text-lg text-gray-800 dark:text-white flex items-center gap-2">
                                            <div className="p-1.5 rounded-lg" style={{ backgroundColor: moduleConfig.color + '18', color: moduleConfig.color }}>
                                                <Icon name="trending_up" size={18} />
                                            </div>
                                            Mensagens por Dia
                                        </h3>
                                    </div>
                                    <select value={range} onChange={(e) => setRange(e.target.value)} aria-label="Período" className="bg-gray-50 dark:bg-[#0b1120] border-none text-xs rounded-lg px-3 py-1.5 text-gray-600 dark:text-gray-300 font-bold outline-none">
                                        <option value="7d">7 dias</option>
                                        <option value="30d">30 dias</option>
                                        <option value="90d">90 dias</option>
                                    </select>
                                </div>

                                <div className="flex-1 w-full min-h-[220px]">
                                    <ResponsiveContainer width="100%" height="100%">
                                        <AreaChart data={stats.activityChart} margin={{ top: 5, right: 0, left: -20, bottom: 0 }}>
                                            <defs>
                                                <linearGradient id="colorMsgs" x1="0" y1="0" x2="0" y2="1">
                                                    <stop offset="5%" stopColor={moduleConfig.color} stopOpacity={0.3} />
                                                    <stop offset="95%" stopColor={moduleConfig.color} stopOpacity={0} />
                                                </linearGradient>
                                            </defs>
                                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#334155" opacity={0.1} />
                                            <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: '#94A3B8', fontSize: 10 }} dy={10} />
                                            <YAxis axisLine={false} tickLine={false} tick={{ fill: '#94A3B8', fontSize: 10 }} />
                                            <Tooltip contentStyle={{ backgroundColor: '#1E293B', color: '#F8FAFC', border: 'none', borderRadius: '8px' }} itemStyle={{ color: moduleConfig.color }} />
                                            <Area type="monotone" dataKey="msgs" stroke={moduleConfig.color} strokeWidth={3} fillOpacity={1} fill="url(#colorMsgs)" />
                                        </AreaChart>
                                    </ResponsiveContainer>
                                </div>
                            </div>

                            {/* Funnel Chart */}
                            <div className="bg-white dark:bg-[#1e293b] rounded-3xl p-6 shadow-lg border border-gray-100 dark:border-gray-800 flex flex-col relative overflow-hidden">
                                <h3 className="font-bold text-lg text-gray-800 dark:text-white mb-1 flex items-center gap-2 flex-shrink-0">
                                    <div className="p-1.5 rounded-lg" style={{ backgroundColor: moduleConfig.color + '18', color: moduleConfig.color }}>
                                        <Icon name="filter_list" size={18} />
                                    </div>
                                    Funil de Vendas
                                </h3>

                                <div className="flex-1 min-h-0 relative flex flex-col items-center justify-center">
                                    <div className="w-full relative" style={{ height: 180 }}>
                                        <ResponsiveContainer width="100%" height="100%">
                                            <PieChart>
                                                <Pie data={funnelData} cx="50%" cy="50%" innerRadius={60} outerRadius={80} paddingAngle={5} dataKey="value" stroke="none" cornerRadius={5}>
                                                    {funnelData.map((_entry, index) => (
                                                        <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                                                    ))}
                                                </Pie>
                                                <Tooltip contentStyle={{ backgroundColor: '#1E293B', color: '#F8FAFC', border: 'none', borderRadius: '8px' }} />
                                            </PieChart>
                                        </ResponsiveContainer>

                                        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                                            <span className="text-3xl font-black text-gray-800 dark:text-white">{stats.kpis.totalLeads}</span>
                                            <span className="text-[10px] text-gray-400 uppercase tracking-widest font-bold">Leads</span>
                                        </div>
                                    </div>

                                    <div className="w-full px-2 mt-2 flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
                                        {funnelData.map((entry, index) => (
                                            <div key={index} className="flex items-center gap-2">
                                                <div className="w-3 h-3 rounded-full" style={{ backgroundColor: COLORS[index % COLORS.length] }} />
                                                <span className="text-xs font-bold text-gray-600 dark:text-gray-300">{entry.name}</span>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* TASKS & REMINDERS */}
                        {tasks.length > 0 && (
                            <div className="bg-white dark:bg-[#1e293b] rounded-3xl p-6 shadow-lg border border-gray-100 dark:border-gray-800 flex flex-col">
                                <h3 className="font-bold text-lg text-gray-800 dark:text-white mb-4 flex items-center gap-2">
                                    <div className="p-1.5 rounded-lg bg-primary/10 text-primary">
                                        <Icon name="assignment" size={18} />
                                    </div>
                                    Tarefas e Lembretes (Pendentes)
                                </h3>
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                    {tasks.map(task => (
                                        <div key={task.id} className="p-4 rounded-2xl bg-gray-50 dark:bg-gray-800/50 border border-gray-100 dark:border-gray-700 flex justify-between items-center group">
                                            <div className="min-w-0">
                                                <p className="text-sm font-bold text-gray-800 dark:text-gray-200 truncate">{task.title}</p>
                                                <div className="flex items-center gap-2 mt-1">
                                                    <Icon name="event" size={12} className="text-gray-400" />
                                                    <span className="text-[10px] text-gray-500 font-medium">
                                                        {new Date(task.due_date).toLocaleDateString()}
                                                    </span>
                                                </div>
                                            </div>
                                            <button
                                                onClick={() => completeTask(task.id)}
                                                className="w-8 h-8 rounded-full bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-600 flex items-center justify-center text-gray-400 hover:text-green-500 hover:border-green-500 transition-all opacity-0 group-hover:opacity-100"
                                            >
                                                <Icon name="check" size={16} />
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
};

const KpiCard = ({ title, value, icon, trend, gradFrom, gradTo }: {
    title: string; value: number | string; icon: string; trend: string; gradFrom: string; gradTo: string;
}) => (
    <div className="bg-white dark:bg-[#1e293b] p-6 rounded-3xl shadow-lg border border-gray-100 dark:border-gray-700 hover:shadow-2xl hover:-translate-y-1 transition-all duration-300 group relative overflow-hidden">
        <div className={`absolute -right-6 -top-6 w-32 h-32 bg-gradient-to-br ${gradFrom} ${gradTo} opacity-10 rounded-full blur-3xl group-hover:scale-150 transition-transform duration-700`} />
        <div className="flex justify-between items-start mb-6 relative z-10">
            <div>
                <p className="text-gray-500 dark:text-gray-400 text-sm font-bold uppercase tracking-wider mb-2">{title}</p>
                <h4 className="text-4xl font-black text-gray-800 dark:text-white tracking-tight">{value}</h4>
            </div>
            <div className={`w-14 h-14 rounded-2xl bg-gradient-to-br ${gradFrom} ${gradTo} flex items-center justify-center text-white shadow-lg group-hover:rotate-12 transition-transform duration-300`}>
                <Icon name={icon} className="text-3xl" />
            </div>
        </div>
        <div className="relative z-10 flex items-center gap-2 text-sm font-medium bg-gray-50 dark:bg-gray-800/50 w-fit px-3 py-1.5 rounded-lg border border-gray-100 dark:border-gray-700">
            <Icon name="trending_up" className="text-green-500" size={16} />
            <span className="text-green-600 dark:text-green-400 font-bold">{trend}</span>
        </div>
    </div>
);
