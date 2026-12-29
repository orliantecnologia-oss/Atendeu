import React, { useState, useEffect, useMemo } from 'react';
import { Icon } from '../ui/Icon';
import { useSocket } from '../../hooks/useSocket';
import { authFetch, getApiUrl } from '../../services/api';
import { usePreferences } from '../../hooks/usePreferences';
import { MODULE_CONFIGS, ActivityModule } from '../../utils/modules';
import {
    AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
    ResponsiveContainer, PieChart, Pie, Cell
} from 'recharts';

interface ReportMetrics {
    totalLeads: number;
    conversions: number;
    conversionRate: number;
    totalMessages: number;
    avgResponseTime: number;
    totalOrders: number;
    revenue: number;
    activeChats: number;
    topChannels: Array<{ name: string; value: number }>;
    dailyActivity: Array<{ date: string; leads: number; messages: number; orders: number }>;
    funnelBreakdown: Array<{ name: string; value: number }>;
    previous: Record<'totalLeads' | 'totalMessages' | 'totalOrders' | 'revenue', number> | null;
}

type DateRange = '7d' | '30d' | '90d' | 'custom';

const DATE_LABELS: Record<DateRange, string> = {
    '7d': 'Últimos 7 dias',
    '30d': 'Últimos 30 dias',
    '90d': 'Últimos 90 dias',
    custom: 'Personalizado'
};

const CHART_COLORS = ['#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6', '#EC4899', '#06B6D4', '#F97316'];


const exportCSV = (metrics: ReportMetrics, range: string) => {
    const header = 'Data,Leads,Mensagens,Pedidos\n';
    const rows = metrics.dailyActivity.map(d => `${d.date},${d.leads},${d.messages},${d.orders}`).join('\n');
    const summary = `\n\nResumo (${DATE_LABELS[range as DateRange] || range})\nTotal Leads,${metrics.totalLeads}\nConversões,${metrics.conversions}\nTaxa Conv,${metrics.conversionRate}%\nMensagens,${metrics.totalMessages}\nPedidos,${metrics.totalOrders}\nReceita,R$ ${metrics.revenue.toFixed(2)}`;
    const blob = new Blob([header + rows + summary], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `relatorio-${range}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
};

export const ReportingDashboard: React.FC = () => {
    const [dateRange, setDateRange] = useState<DateRange>('30d');
    const [metrics, setMetrics] = useState<ReportMetrics | null>(null);
    const [loading, setLoading] = useState(false); // Changed to false initially, will load when session is selected
    const [sessions, setSessions] = useState<any[]>([]);
    const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);

    const { preferences } = usePreferences();
    const activeModule = ((preferences as any).activeModule || 'default') as ActivityModule;
    const moduleConfig = MODULE_CONFIGS[activeModule];

    // Fetch sessions
    const fetchSessions = async () => {
        try {
            const res = await authFetch(getApiUrl('/api/sessions'));
            if (res.ok) {
                const data = await res.json();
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
    }, []);

    const fetchMetrics = async () => {
        if (!selectedSessionId) return;
        setLoading(true);
        try {
            const res = await authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/stats?range=${dateRange}`));
            if (res.ok) {
                const data = await res.json();
                setMetrics({
                    totalLeads: data.totalLeads || 0,
                    conversions: data.conversions || 0,
                    conversionRate: data.conversionRate || 0,
                    totalMessages: data.totalMessages || 0,
                    avgResponseTime: data.avgResponseTime || 0,
                    totalOrders: data.totalOrders || 0,
                    revenue: data.revenue || 0,
                    activeChats: data.activeChats || 0,
                    topChannels: data.topChannels || [],
                    dailyActivity: data.dailyActivity || [],
                    funnelBreakdown: data.funnelBreakdown || [],
                    previous: data.previous || null
                });
            }
        } catch (error) {
            console.error('Erro ao carregar métricas:', error);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (selectedSessionId) {
            fetchMetrics();
        }
    }, [dateRange, selectedSessionId]);

    // Auto-refresh every 30s
    useEffect(() => {
        if (!selectedSessionId) return;
        const interval = setInterval(fetchMetrics, 30000);
        return () => clearInterval(interval);
    }, [dateRange, selectedSessionId]);

    const kpiCards = useMemo(() => {
        if (!metrics) return [];
        // Sem movimento no período anterior não há com o que comparar.
        const change = (key: 'totalLeads' | 'totalMessages' | 'totalOrders' | 'revenue') => {
            const before = metrics.previous?.[key];
            return before ? Math.round(((metrics[key] - before) / before) * 100) : null;
        };
        return [
            { title: 'Total de Leads', value: metrics.totalLeads.toString(), icon: 'groups', change: change('totalLeads'), gradFrom: 'from-blue-500', gradTo: 'to-indigo-600' },
            { title: 'Taxa Conversão', value: `${metrics.conversionRate}%`, icon: 'trending_up', change: null, gradFrom: 'from-emerald-400', gradTo: 'to-green-600' },
            { title: 'Mensagens', value: metrics.totalMessages.toLocaleString('pt-BR'), icon: 'chat_bubble', change: change('totalMessages'), gradFrom: 'from-cyan-500', gradTo: 'to-teal-600' },
            { title: 'Tempo Resposta', value: `${metrics.avgResponseTime}min`, icon: 'timer', change: null, gradFrom: 'from-amber-400', gradTo: 'to-orange-500' },
            { title: 'Pedidos', value: metrics.totalOrders.toString(), icon: 'shopping_bag', change: change('totalOrders'), gradFrom: 'from-orange-500', gradTo: 'to-red-500' },
            { title: 'Receita', value: `R$ ${metrics.revenue.toFixed(0)}`, icon: 'payments', change: change('revenue'), gradFrom: 'from-violet-500', gradTo: 'to-purple-600' }
        ];
    }, [metrics]);

    if (!selectedSessionId && sessions.length === 0) {
        return (
            <div className="flex items-center justify-center h-[60vh]">
                <div className="flex flex-col items-center gap-4">
                    <p className="text-gray-400">Nenhuma conexão encontrada.</p>
                </div>
            </div>
        );
    }

    if (loading && !metrics) {
        return (
            <div className="flex items-center justify-center h-[60vh]">
                <div className="flex flex-col items-center gap-4">
                    <div className="w-16 h-16 rounded-full border-4 border-primary border-t-transparent animate-spin" />
                    <p className="text-gray-400 animate-pulse">Gerando relatório...</p>
                </div>
            </div>
        );
    }

    if (!metrics) return null;

    return (
        <div className="flex flex-col gap-6 -m-2">
            {/* HEADER */}
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                    <div className="p-3 rounded-xl" style={{ backgroundColor: moduleConfig.color + '18', color: moduleConfig.color }}>
                        <Icon name="analytics" size={28} />
                    </div>
                    <div>
                        <h1 className="text-2xl font-bold text-gray-800 dark:text-white">Relatórios</h1>
                        <p className="text-sm text-gray-500">Performance & análise de dados</p>
                    </div>
                </div>

                <div className="flex items-center gap-3 flex-wrap">
                    {/* Session Selector */}
                    <div className="relative">
                        <select
                            value={selectedSessionId || ''}
                            onChange={e => setSelectedSessionId(e.target.value)}
                            className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl px-4 py-2.5 text-sm font-medium focus:ring-2 focus:ring-primary outline-none appearance-none pr-10 cursor-pointer shadow-sm"
                        >
                            {sessions.map(s => <option key={s.id} value={s.id}>{s.name || s.id}</option>)}
                        </select>
                        <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-gray-400">
                            <Icon name="expand_more" size={18} />
                        </div>
                    </div>

                    {/* Date Range Pills */}
                    <div className="flex bg-gray-100 dark:bg-gray-800 rounded-xl p-1 gap-0.5">
                        {Object.entries(DATE_LABELS).filter(([k]) => k !== 'custom').map(([key, label]) => (
                            <button
                                key={key}
                                onClick={() => setDateRange(key as DateRange)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${dateRange === key
                                    ? 'bg-white dark:bg-gray-700 text-gray-800 dark:text-white shadow-sm'
                                    : 'text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
                                    }`}
                            >
                                {label}
                            </button>
                        ))}
                    </div>

                    {/* Export Buttons */}
                    <button
                        onClick={() => exportCSV(metrics, dateRange)}
                        className="flex items-center gap-2 px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-xs font-bold shadow-lg shadow-emerald-500/20 transition-all hover:-translate-y-0.5"
                    >
                        <Icon name="download" size={16} /> CSV
                    </button>
                </div>
            </div>

            {/* KPI GRID */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
                {kpiCards.map((kpi, i) => (
                    <div key={i} className="bg-white dark:bg-[#1e293b] p-5 rounded-2xl shadow-lg border border-gray-100 dark:border-gray-700 hover:shadow-xl hover:-translate-y-0.5 transition-all group relative overflow-hidden">
                        <div className={`absolute -right-4 -top-4 w-24 h-24 bg-gradient-to-br ${kpi.gradFrom} ${kpi.gradTo} opacity-[0.07] rounded-full blur-2xl group-hover:scale-150 transition-transform duration-500`} />
                        <div className="flex items-center justify-between mb-3">
                            <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${kpi.gradFrom} ${kpi.gradTo} flex items-center justify-center text-white shadow-sm`}>
                                <Icon name={kpi.icon} size={18} />
                            </div>
                            {kpi.change !== null && (
                                <span
                                    title="Em relação ao período anterior"
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${kpi.change >= 0 ? 'bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-400' : 'bg-red-50 text-red-600 dark:bg-red-900/30 dark:text-red-300'}`}
                                >
                                    {kpi.change > 0 && '+'}
                                    {kpi.change}%
                                </span>
                            )}
                        </div>
                        <p className="text-2xl font-black text-gray-800 dark:text-white">{kpi.value}</p>
                        <p className="text-[10px] text-gray-400 font-bold uppercase tracking-wider mt-1">{kpi.title}</p>
                    </div>
                ))}
            </div>

            {/* CHARTS ROW */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Activity Trend */}
                <div className="lg:col-span-2 bg-white dark:bg-[#1e293b] rounded-2xl p-6 shadow-lg border border-gray-100 dark:border-gray-800">
                    <div className="flex items-center justify-between mb-4">
                        <h3 className="font-bold text-gray-800 dark:text-white flex items-center gap-2">
                            <Icon name="show_chart" size={18} style={{ color: moduleConfig.color }} />
                            Atividade Diária
                        </h3>
                    </div>
                    <div className="h-[280px]">
                        <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={metrics.dailyActivity} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
                                <defs>
                                    <linearGradient id="gradLeads" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.3} />
                                        <stop offset="95%" stopColor="#3B82F6" stopOpacity={0} />
                                    </linearGradient>
                                    <linearGradient id="gradMsgs" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="#10B981" stopOpacity={0.3} />
                                        <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                                    </linearGradient>
                                </defs>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#334155" opacity={0.1} />
                                <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fill: '#94A3B8', fontSize: 10 }} />
                                <YAxis axisLine={false} tickLine={false} tick={{ fill: '#94A3B8', fontSize: 10 }} />
                                <Tooltip contentStyle={{ backgroundColor: '#1E293B', color: '#F8FAFC', border: 'none', borderRadius: '8px', fontSize: '12px' }} />
                                <Area type="monotone" dataKey="leads" stroke="#3B82F6" strokeWidth={2} fill="url(#gradLeads)" name="Leads" />
                                <Area type="monotone" dataKey="messages" stroke="#10B981" strokeWidth={2} fill="url(#gradMsgs)" name="Msgs" />
                            </AreaChart>
                        </ResponsiveContainer>
                    </div>
                </div>

                {/* Funnel */}
                <div className="bg-white dark:bg-[#1e293b] rounded-2xl p-6 shadow-lg border border-gray-100 dark:border-gray-800">
                    <h3 className="font-bold text-gray-800 dark:text-white flex items-center gap-2 mb-4">
                        <Icon name="filter_list" size={18} style={{ color: moduleConfig.color }} />
                        Funil de Conversão
                    </h3>
                    <div className="h-[200px]">
                        <ResponsiveContainer width="100%" height="100%">
                            <PieChart>
                                <Pie data={metrics.funnelBreakdown} cx="50%" cy="50%" innerRadius={50} outerRadius={75} paddingAngle={4} dataKey="value" stroke="none" cornerRadius={4}>
                                    {metrics.funnelBreakdown.map((_, i) => (
                                        <Cell key={i} fill={CHART_COLORS[i]} />
                                    ))}
                                </Pie>
                                <Tooltip contentStyle={{ backgroundColor: '#1E293B', color: '#F8FAFC', border: 'none', borderRadius: '8px' }} />
                            </PieChart>
                        </ResponsiveContainer>
                    </div>
                    <div className="flex flex-wrap justify-center gap-x-4 gap-y-2 mt-2">
                        {metrics.funnelBreakdown.map((entry, i) => (
                            <div key={i} className="flex items-center gap-1.5 text-xs">
                                <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: CHART_COLORS[i] }} />
                                <span className="text-gray-500 dark:text-gray-400 font-medium">{entry.name}</span>
                                <span className="text-gray-800 dark:text-white font-bold">{entry.value}</span>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {/* BOTTOM ROW */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Channel Distribution */}
                <div className="bg-white dark:bg-[#1e293b] rounded-2xl p-6 shadow-lg border border-gray-100 dark:border-gray-800">
                    <h3 className="font-bold text-gray-800 dark:text-white flex items-center gap-2 mb-5">
                        <Icon name="device_hub" size={18} style={{ color: moduleConfig.color }} />
                        Canais de Origem
                    </h3>
                    <div className="space-y-4">
                        {metrics.topChannels.map((channel, i) => (
                            <div key={i} className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-lg flex items-center justify-center text-white text-xs font-bold" style={{ backgroundColor: CHART_COLORS[i] }}>
                                    {channel.value}%
                                </div>
                                <div className="flex-1">
                                    <div className="flex items-center justify-between mb-1">
                                        <span className="text-sm font-bold text-gray-700 dark:text-gray-300">{channel.name}</span>
                                        <span className="text-xs text-gray-400">{channel.value}%</span>
                                    </div>
                                    <div className="h-1.5 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden">
                                        <div className="h-full rounded-full transition-all duration-700" style={{ width: `${channel.value}%`, backgroundColor: CHART_COLORS[i] }} />
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Orders Trend */}
                <div className="bg-white dark:bg-[#1e293b] rounded-2xl p-6 shadow-lg border border-gray-100 dark:border-gray-800">
                    <h3 className="font-bold text-gray-800 dark:text-white flex items-center gap-2 mb-4">
                        <Icon name="bar_chart" size={18} style={{ color: moduleConfig.color }} />
                        Pedidos por Dia
                    </h3>
                    <div className="h-[200px]">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={metrics.dailyActivity} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#334155" opacity={0.1} />
                                <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fill: '#94A3B8', fontSize: 10 }} />
                                <YAxis axisLine={false} tickLine={false} tick={{ fill: '#94A3B8', fontSize: 10 }} />
                                <Tooltip contentStyle={{ backgroundColor: '#1E293B', color: '#F8FAFC', border: 'none', borderRadius: '8px' }} />
                                <Bar dataKey="orders" fill={moduleConfig.color} radius={[4, 4, 0, 0]} name="Pedidos" />
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                </div>
            </div>
        </div>
    );
};
