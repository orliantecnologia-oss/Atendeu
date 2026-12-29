import React, { useState, useEffect } from 'react';
import { Icon } from './ui/Icon';
import { authFetch, clearSession, getApiUrl } from '../services/api';
import { AdminSidebar } from './admin/AdminSidebar';

import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts';

interface Company {
    id: string;
    plan_id: string;
    status: string;
    trial_ends_at: number;
    ip_address: string;
    created_at: number;
    admin_name: string;
    admin_email: string;
}

interface Metrics {
    total: number;
    active: number;
    trial: number;
    banned: number;
    revenue: number;
    recentSignups: number;
    planDistribution: { plan_id: string; count: number }[];
}

type TabKey = 'dashboard' | 'subscribers' | 'geo' | 'settings';

export const MasterAdminDashboard: React.FC = () => {
    const [activeTab, setActiveTab] = useState<TabKey>('dashboard');
    const [companies, setCompanies] = useState<Company[]>([]);
    const [metrics, setMetrics] = useState<Metrics | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [searchTerm, setSearchTerm] = useState('');
    const [locations, setLocations] = useState<Record<string, string>>({});

    // Estados para Configurações (Efí Pay)
    const [settings, setSettings] = useState({
        efipay_client_id: '',
        efipay_client_secret: '',
        efipay_pix_key: '',
        efipay_account_id: '',
        efipay_card_active: 'false',
        efipay_sandbox: 'true',
        price_monthly: '97.00',
        price_semiannual: '297.00',
        price_annual: '497.00'
    });
    const [certFile, setCertFile] = useState<File | null>(null);
    const [savingSettings, setSavingSettings] = useState(false);

    const fetchLocations = async (compList: Company[]) => {
        const uniqueIps = Array.from(new Set(compList.slice(0, 15).map(c => c.ip_address).filter(Boolean)));
        for (const ip of uniqueIps) {
            if (locations[ip] || ip === '127.0.0.1' || ip === '::1') continue;
            try {
                const res = await authFetch(getApiUrl(`/api/admin/geo/${encodeURIComponent(ip)}`));
                if (!res.ok) continue;
                const { location } = await res.json();
                if (location) setLocations(prev => ({ ...prev, [ip]: location }));
            } catch (err) {
                console.warn('Falha ao localizar IP:', ip);
            }
        }
    };

    useEffect(() => {
        if (companies.length > 0) {
            fetchLocations(companies);
        }
    }, [companies]);

    const fetchData = async () => {
        try {
            setLoading(true);
            const [compRes, metRes] = await Promise.all([
                authFetch(getApiUrl('/api/admin/companies')),
                authFetch(getApiUrl('/api/admin/metrics'))
            ]);

            if (!compRes.ok || !metRes.ok) throw new Error('Erro ao carregar dados administrativos.');

            const compData = await compRes.json();
            const metData = await metRes.json();

            setCompanies(compData);
            setMetrics(metData);
        } catch (err: any) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchData();
        fetchSettings();
    }, []);

    const fetchSettings = async () => {
        try {
            const res = await authFetch(getApiUrl('/api/admin/settings'));
            if (res.ok) {
                const data = await res.json();
                setSettings({
                    efipay_client_id: data.efipay_client_id || '',
                    efipay_client_secret: data.efipay_client_secret || '',
                    efipay_pix_key: data.efipay_pix_key || '',
                    efipay_account_id: data.efipay_account_id || '',
                    efipay_card_active: data.efipay_card_active || 'false',
                    efipay_sandbox: data.efipay_sandbox || 'true',
                    price_monthly: data.price_monthly || '97.00',
                    price_semiannual: data.price_semiannual || '297.00',
                    price_annual: data.price_annual || '497.00'
                });
            }
        } catch (err) {
            console.error('Erro ao buscar settings:', err);
        }
    };

    const handleSaveSettings = async (e: React.FormEvent) => {
        e.preventDefault();
        try {
            setSavingSettings(true);

            // 1. Salvar Text Settings
            const res = await authFetch(getApiUrl('/api/admin/settings'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ settings })
            });

            if (!res.ok) throw new Error('Falha ao salvar textos');

            // 2. Salvar Certificado se houver
            if (certFile) {
                const formData = new FormData();
                formData.append('certificate', certFile);
                const certRes = await authFetch(getApiUrl('/api/admin/settings/certificate'), {
                    method: 'POST',
                    body: formData
                });
                if (!certRes.ok) throw new Error('Falha ao enviar certificado');
            }

            alert('Configurações salvas com absoluto sucesso!');
            setCertFile(null);
        } catch (err: any) {
            alert('Erro ao salvar: ' + err.message);
        } finally {
            setSavingSettings(false);
        }
    };

    const handleAction = async (id: string, action: string, daysToAdd?: number) => {
        if (action === 'delete' && !window.confirm('Tem certeza? Isso apagará a empresa e TUDO que ela cadastrou.')) return;
        try {
            const res = await authFetch(getApiUrl(`/api/admin/companies/${id}/action`), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action, daysToAdd })
            });

            const data = await res.json();
            if (!res.ok) throw new Error(data.error);

            alert(data.message);
            fetchData();
        } catch (err: any) {
            alert('Erro: ' + err.message);
        }
    };

    const handleLogout = () => {
        clearSession();
        window.location.href = '/';
    };

    const filteredCompanies = companies.filter(c =>
        c.admin_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.admin_email?.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.id.toLowerCase().includes(searchTerm.toLowerCase())
    );

    if (loading) return (
        <div className="h-screen flex items-center justify-center bg-[#020617] text-white">
            <div className="flex flex-col items-center gap-4">
                <div className="w-12 h-12 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
                <p className="font-bold animate-pulse uppercase tracking-widest text-xs">Sincronizando Ecossistema Mestre...</p>
            </div>
        </div>
    );

    if (error) {
        return (
            <div className="h-screen bg-[#020617] flex items-center justify-center p-6">
                <div className="max-w-md w-full bg-rose-500/10 border border-rose-500/20 rounded-[2.5rem] p-8 text-center">
                    <div className="w-20 h-20 rounded-full bg-rose-500/20 flex items-center justify-center mx-auto mb-6">
                        <Icon name="error" className="text-rose-500" size={40} />
                    </div>
                    <h2 className="text-2xl font-black text-white mb-4">Erro de Conexão</h2>
                    <p className="text-slate-400 mb-8 leading-relaxed">{error}</p>
                    <div className="flex flex-col gap-3">
                        <button onClick={() => window.location.reload()} className="w-full py-4 bg-white/5 hover:bg-white/10 text-white rounded-2xl font-bold transition-all border border-white/10">Tentar Novamente</button>
                        <button onClick={handleLogout} className="w-full py-4 bg-rose-600 hover:bg-rose-500 text-white rounded-2xl font-bold transition-all shadow-lg shadow-rose-600/20">Sair e Refazer Login</button>
                    </div>
                </div>
            </div>
        );
    }

    const renderDashboard = () => (
        <div className="space-y-8 animate-fade-in">
            {/* Header das Métricas */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                {[
                    { label: 'Faturamento Bruto', value: `R$ ${metrics?.revenue.toLocaleString()}`, icon: 'payments', color: 'text-emerald-400', bg: 'bg-emerald-500/10' },
                    { label: 'Assinantes Ativos', value: metrics?.active, icon: 'verified_user', color: 'text-indigo-400', bg: 'bg-indigo-500/10' },
                    { label: 'Em Período Trial', value: metrics?.trial, icon: 'hourglass_empty', color: 'text-amber-400', bg: 'bg-amber-500/10' },
                    { label: 'Novos (7 dias)', value: metrics?.recentSignups, icon: 'person_add', color: 'text-teal-400', bg: 'bg-teal-500/10' },
                ].map((stat, i) => (
                    <div key={i} className="bg-slate-900/40 border border-white/5 p-6 rounded-3xl shadow-xl hover:bg-slate-800/50 transition-all">
                        <div className="flex items-center justify-between mb-4">
                            <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{stat.label}</p>
                            <div className={`w-10 h-10 rounded-xl ${stat.bg} ${stat.color} flex items-center justify-center`}>
                                <Icon name={stat.icon} size={20} />
                            </div>
                        </div>
                        <p className="text-3xl font-black text-white">{stat.value}</p>
                    </div>
                ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Gráfico de Planos */}
                <div className="lg:col-span-2 bg-slate-900/40 border border-white/5 rounded-[2.5rem] p-8 shadow-2xl relative overflow-hidden">
                    <h3 className="text-xl font-bold text-white mb-8 flex items-center gap-2">
                        <Icon name="bar_chart" className="text-indigo-400" /> Distribuição de Planos
                    </h3>
                    <div className="h-64 mt-4">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={metrics?.planDistribution || []}>
                                <XAxis
                                    dataKey="plan_id"
                                    axisLine={false}
                                    tickLine={false}
                                    tick={{ fill: '#64748b', fontSize: 10, fontWeight: 800 }}
                                    dy={10}
                                />
                                <Tooltip
                                    cursor={{ fill: 'rgba(255,255,255,0.05)' }}
                                    content={({ active, payload }) => {
                                        if (active && payload && payload.length) {
                                            return (
                                                <div className="bg-slate-950 border border-white/10 p-3 rounded-xl shadow-2xl">
                                                    <p className="text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1">{payload[0].payload.plan_id}</p>
                                                    <p className="text-sm font-black text-white">{payload[0].value} Assinantes</p>
                                                </div>
                                            );
                                        }
                                        return null;
                                    }}
                                />
                                <Bar
                                    dataKey="count"
                                    radius={[8, 8, 0, 0]}
                                    barSize={40}
                                >
                                    {metrics?.planDistribution.map((entry, index) => (
                                        <Cell
                                            key={`cell-${index}`}
                                            fill={index % 2 === 0 ? '#6366f1' : '#818cf8'}
                                        />
                                    ))}
                                </Bar>
                            </BarChart>
                        </ResponsiveContainer>
                    </div>
                </div>

                {/* Resumo de Atividade */}
                <div className="bg-slate-900/40 border border-white/5 rounded-[2.5rem] p-8 shadow-2xl">
                    <h3 className="text-xl font-bold text-white mb-6 flex items-center gap-2">
                        <Icon name="history" className="text-emerald-400" /> Atividade Recente
                    </h3>
                    <div className="space-y-6">
                        {companies.slice(0, 5).map((c, i) => (
                            <div key={i} className="flex items-start gap-3 border-l-2 border-slate-800 pl-4 py-1">
                                <div className="min-w-0">
                                    <p className="text-xs font-bold text-white truncate">{c.admin_name}</p>
                                    <p className="text-[10px] text-slate-500">{new Date(c.created_at).toLocaleString('pt-BR')}</p>
                                    <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-500 text-[8px] font-black uppercase">Novo Registro</span>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );

    const renderSubscribers = () => (
        <div className="bg-slate-900/40 border border-white/5 rounded-[2.5rem] shadow-2xl overflow-hidden animate-fade-in">
            <div className="p-8 border-b border-white/5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-slate-800/10">
                <h3 className="text-xl font-bold text-white flex items-center gap-2">
                    <Icon name="groups" className="text-indigo-400" /> Gestão de Assinantes
                </h3>
                <div className="relative">
                    <Icon name="search" className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" size={18} />
                    <input
                        type="text"
                        placeholder="Pesquisar Mestre..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="bg-slate-950/50 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white focus:outline-none focus:border-indigo-500/50 transition-all w-full sm:w-80"
                    />
                </div>
            </div>

            <div className="overflow-x-auto min-h-[400px]">
                <table className="w-full text-left border-collapse">
                    <thead>
                        <tr className="bg-slate-800/30 border-b border-white/5 text-[10px] font-black text-slate-500 uppercase tracking-widest">
                            <th className="p-6">Assinante</th>
                            <th className="p-6 text-center">Plano</th>
                            <th className="p-6 text-center">Expiração</th>
                            <th className="p-6">Conexão / IP</th>
                            <th className="p-6 text-right">Ações</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                        {filteredCompanies.map(c => (
                            <tr key={c.id} className="hover:bg-slate-800/30 transition-colors group">
                                <td className="p-6">
                                    <div className="flex items-center gap-4">
                                        <div className="w-10 h-10 rounded-full bg-slate-800 border border-white/5 flex items-center justify-center text-indigo-400">
                                            <Icon name="person" size={20} />
                                        </div>
                                        <div>
                                            <div className="font-bold text-white text-sm">{c.admin_name}</div>
                                            <div className="text-[10px] text-slate-500 font-medium lowercase tracking-tight">{c.admin_email}</div>
                                        </div>
                                    </div>
                                </td>
                                <td className="p-6 text-center">
                                    <span className={`px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest border ${c.plan_id === 'trial' ? 'bg-slate-500/10 border-slate-500/20 text-slate-400' : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400'
                                        }`}>
                                        {c.plan_id}
                                    </span>
                                </td>
                                <td className="p-6 text-center">
                                    <div className={`text-xs font-black ${c.trial_ends_at < Date.now() ? 'text-rose-500' : 'text-emerald-500'}`}>
                                        {new Date(c.trial_ends_at).toLocaleDateString('pt-BR')}
                                    </div>
                                    <div className="text-[8px] text-slate-500 uppercase font-black tracking-tighter">Vencimento</div>
                                </td>
                                <td className="p-6">
                                    <div className="flex items-center gap-2 mb-1">
                                        <span className={`w-2 h-2 rounded-full ${c.status === 'active' ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                                        <span className="text-[10px] font-bold text-white uppercase">{c.status}</span>
                                    </div>
                                    <div className="text-[10px] text-slate-500 font-mono tracking-tighter flex items-center gap-1">
                                        <Icon name="public" size={10} /> {c.ip_address}
                                    </div>
                                </td>
                                <td className="p-6">
                                    <div className="flex items-center justify-end gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                                        <button
                                            onClick={() => {
                                                const days = window.prompt('Quantos dias deseja adicionar?', '30');
                                                if (days) handleAction(c.id, 'extend_trial', parseInt(days));
                                            }}
                                            className="p-2.5 rounded-xl bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500 hover:text-white transition-all shadow-lg shadow-indigo-500/5"
                                            title="Extender Período"
                                        >
                                            <Icon name="event_repeat" size={18} />
                                        </button>
                                        <button onClick={() => handleAction(c.id, c.status === 'active' ? 'ban' : 'unban')} className={`p-2.5 rounded-xl border transition-all ${c.status === 'active' ? 'bg-rose-500/10 border-rose-500/20 text-rose-500 hover:bg-rose-500 hover:text-white' : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-500 hover:bg-emerald-500 hover:text-white'
                                            }`}>
                                            <Icon name={c.status === 'active' ? 'gpp_bad' : 'verified'} size={18} />
                                        </button>
                                    </div>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );

    const renderGeo = () => (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 animate-fade-in">
            <div className="lg:col-span-2 bg-slate-900/40 border border-white/5 rounded-[2.5rem] p-8 shadow-2xl">
                <h3 className="text-xl font-bold text-white mb-8 flex items-center gap-2">
                    <Icon name="map" className="text-emerald-400" /> Mapa de Conexões em Nuvem
                </h3>
                <div className="h-96 rounded-3xl bg-slate-950/50 border border-white/5 relative overflow-hidden flex items-center justify-center">
                    <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,_var(--tw-gradient-stops))] from-emerald-500/5 via-transparent to-transparent pointer-events-none" />
                    <div className="text-center space-y-4 relative z-10 p-10">
                        <div className="w-20 h-20 rounded-full bg-emerald-500/10 flex items-center justify-center mx-auto ring-1 ring-emerald-500/20 animate-pulse">
                            <Icon name="location_searching" className="text-emerald-500" size={32} />
                        </div>
                        <h4 className="text-white font-black uppercase tracking-widest text-sm">Monitoramento GPS Ativado</h4>
                        <p className="text-slate-500 text-xs max-w-xs mx-auto font-medium leading-relaxed">Cruzando dados de latência e localização geográfica dos últimos logs de acesso administrativo.</p>
                    </div>
                </div>
            </div>

            <div className="bg-slate-900/40 border border-white/5 rounded-[2.5rem] p-8 shadow-2xl">
                <h3 className="text-xl font-bold text-white mb-6 flex items-center gap-2">
                    <Icon name="flag" className="text-indigo-400" /> Top Regiões (IP-API)
                </h3>
                <div className="space-y-4">
                    {companies.slice(0, 10).map((c, i) => (
                        <div key={i} className="p-4 rounded-2xl bg-white/5 border border-white/5 flex items-center justify-between">
                            <div className="min-w-0">
                                <p className="text-xs font-black text-white truncate">{c.admin_name}</p>
                                <p className="text-[10px] text-slate-500 font-mono mt-0.5 truncate uppercase leading-none">
                                    {locations[c.ip_address] || 'Carregando Geo...'}
                                </p>
                            </div>
                            <div className="w-8 h-8 rounded-lg bg-indigo-500/10 flex items-center justify-center text-indigo-400 shrink-0">
                                <Icon name="near_me" size={14} />
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );

    return (
        <div className="flex h-screen bg-[#020617] text-slate-300 overflow-hidden font-sans">
            <AdminSidebar
                activeTab={activeTab}
                onTabChange={setActiveTab}
                onLogout={handleLogout}
            />

            <main className="flex-1 overflow-y-auto p-10 custom-scrollbar mt-0">
                <div className="max-w-7xl mx-auto">
                    {/* Top Content Info */}
                    <div className="flex justify-between items-center mb-12">
                        <div>
                            <h1 className="text-4xl font-black text-white tracking-tighter uppercase italic">
                                {activeTab === 'dashboard' && 'Visão Geral'}
                                {activeTab === 'subscribers' && 'Gestão de Assinantes'}
                                {activeTab === 'geo' && 'Cloud Map'}
                                {activeTab === 'settings' && 'Segurança'}
                            </h1>
                            <p className="text-slate-500 font-bold uppercase tracking-widest text-[10px] mt-1 ml-1 opacity-60 flex items-center gap-2">
                                <Icon name="verified" size={12} className="text-emerald-500" /> Sincronizado em tempo real com o Núcleo
                            </p>
                        </div>
                        <div className="flex items-center gap-4">
                            <div className="px-5 py-3 rounded-2xl bg-slate-900/80 border border-white/5 flex items-center gap-3 backdrop-blur-md">
                                <div className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
                                <span className="text-xs font-black text-white uppercase tracking-widest">Servidor Online</span>
                            </div>
                        </div>
                    </div>

                    {/* Conteúdo Dinâmico */}
                    {activeTab === 'dashboard' && renderDashboard()}
                    {activeTab === 'subscribers' && renderSubscribers()}
                    {activeTab === 'geo' && renderGeo()}
                    {activeTab === 'settings' && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 animate-fade-in">
                            {/* Formulário de Configuração */}
                            <div className="bg-slate-900/40 border border-white/5 rounded-[3rem] p-10 shadow-2xl">
                                <div className="flex items-center gap-4 mb-8">
                                    <div className="w-12 h-12 rounded-2xl bg-indigo-500/10 flex items-center justify-center text-indigo-400">
                                        <Icon name="payments" size={24} />
                                    </div>
                                    <div>
                                        <h3 className="text-xl font-black text-white uppercase italic tracking-tighter">Gateway Efí Pay</h3>
                                        <p className="text-[10px] text-slate-500 font-bold uppercase tracking-widest">Configuração do Pix Automático</p>
                                    </div>
                                </div>

                                <form onSubmit={handleSaveSettings} className="space-y-6">
                                    <div className="grid grid-cols-2 gap-4">
                                        <div className="space-y-2">
                                            <label className="text-[10px] font-black text-slate-500 uppercase ml-1">Ambiente</label>
                                            <select
                                                value={settings.efipay_sandbox}
                                                onChange={e => setSettings({ ...settings, efipay_sandbox: e.target.value })}
                                                className="w-full bg-slate-950/50 border border-white/10 rounded-2xl p-4 text-sm text-white focus:outline-none focus:border-indigo-500 transition-all font-bold"
                                            >
                                                <option value="true">Homologação (Sandbox)</option>
                                                <option value="false">Produção (Live)</option>
                                            </select>
                                        </div>
                                        <div className="space-y-2">
                                            <label className="text-[10px] font-black text-slate-500 uppercase ml-1">Chave Pix</label>
                                            <input
                                                type="text"
                                                placeholder="Sua chave cadastrada na Efí"
                                                value={settings.efipay_pix_key}
                                                onChange={e => setSettings({ ...settings, efipay_pix_key: e.target.value })}
                                                className="w-full bg-slate-950/50 border border-white/10 rounded-2xl p-4 text-sm text-white focus:outline-none focus:border-indigo-500 transition-all font-bold"
                                            />
                                        </div>
                                    </div>

                                    <div className="space-y-2">
                                        <label className="text-[10px] font-black text-slate-500 uppercase ml-1">Client ID</label>
                                        <input
                                            type="text"
                                            value={settings.efipay_client_id}
                                            onChange={e => setSettings({ ...settings, efipay_client_id: e.target.value })}
                                            className="w-full bg-slate-950/50 border border-white/10 rounded-2xl p-4 text-sm text-white font-mono focus:outline-none focus:border-indigo-500 transition-all"
                                        />
                                    </div>

                                    <div className="space-y-2">
                                        <label className="text-[10px] font-black text-slate-500 uppercase ml-1">Client Secret</label>
                                        <input
                                            type="password"
                                            value={settings.efipay_client_secret}
                                            onChange={e => setSettings({ ...settings, efipay_client_secret: e.target.value })}
                                            className="w-full bg-slate-950/50 border border-white/10 rounded-2xl p-4 text-sm text-white font-mono focus:outline-none focus:border-indigo-500 transition-all"
                                        />
                                    </div>

                                    <div className="grid grid-cols-2 gap-4">
                                        <div className="space-y-2">
                                            <label className="text-[10px] font-black text-slate-500 uppercase ml-1">Efí Account ID (Obrigatório para Cartão)</label>
                                            <input
                                                type="text"
                                                placeholder="Identificador de Conta"
                                                value={settings.efipay_account_id}
                                                onChange={e => setSettings({ ...settings, efipay_account_id: e.target.value })}
                                                className="w-full bg-slate-950/50 border border-white/10 rounded-2xl p-4 text-sm text-white focus:outline-none focus:border-indigo-500 transition-all font-bold"
                                            />
                                        </div>
                                        <div className="space-y-2">
                                            <label className="text-[10px] font-black text-slate-500 uppercase ml-1">Aceitar Cartão?</label>
                                            <select
                                                value={settings.efipay_card_active}
                                                onChange={e => setSettings({ ...settings, efipay_card_active: e.target.value })}
                                                className="w-full bg-slate-950/50 border border-white/10 rounded-2xl p-4 text-sm text-white focus:outline-none focus:border-indigo-500 transition-all font-bold"
                                            >
                                                <option value="false">Desativado</option>
                                                <option value="true">Ativado</option>
                                            </select>
                                        </div>
                                    </div>

                                    <div className="h-px bg-white/5 my-4" />

                                    {/* GRID DE PREÇOS */}
                                    <div className="grid grid-cols-3 gap-4">
                                        <div className="space-y-2">
                                            <label className="text-[10px] font-black text-emerald-500 uppercase ml-1">Mensal (R$)</label>
                                            <input
                                                type="text"
                                                value={settings.price_monthly}
                                                onChange={e => setSettings({ ...settings, price_monthly: e.target.value })}
                                                className="w-full bg-slate-950/50 border border-emerald-500/20 rounded-xl p-3 text-xs text-white focus:outline-none focus:border-emerald-500 transition-all font-bold"
                                            />
                                        </div>
                                        <div className="space-y-2">
                                            <label className="text-[10px] font-black text-indigo-500 uppercase ml-1">Semestral (R$)</label>
                                            <input
                                                type="text"
                                                value={settings.price_semiannual}
                                                onChange={e => setSettings({ ...settings, price_semiannual: e.target.value })}
                                                className="w-full bg-slate-950/50 border border-indigo-500/20 rounded-xl p-3 text-xs text-white focus:outline-none focus:border-indigo-500 transition-all font-bold"
                                            />
                                        </div>
                                        <div className="space-y-2">
                                            <label className="text-[10px] font-black text-amber-500 uppercase ml-1">Anual (R$)</label>
                                            <input
                                                type="text"
                                                value={settings.price_annual}
                                                onChange={e => setSettings({ ...settings, price_annual: e.target.value })}
                                                className="w-full bg-slate-950/50 border border-amber-500/20 rounded-xl p-3 text-xs text-white focus:outline-none focus:border-amber-500 transition-all font-bold"
                                            />
                                        </div>
                                    </div>

                                    <div className="h-px bg-white/5 my-4" />

                                    <div className="space-y-2">
                                        <label className="text-[10px] font-black text-slate-500 uppercase ml-1">Certificado .p12</label>
                                        <div className="relative group">
                                            <input
                                                type="file"
                                                accept=".p12"
                                                onChange={e => setCertFile(e.target.files ? e.target.files[0] : null)}
                                                className="absolute inset-0 opacity-0 cursor-pointer z-10"
                                            />
                                            <div className="w-full bg-slate-950/50 border-2 border-dashed border-white/10 rounded-2xl p-6 text-center group-hover:border-indigo-500/50 transition-all">
                                                <Icon name="upload_file" className="text-slate-600 mb-2 mx-auto" size={32} />
                                                <p className="text-xs font-bold text-slate-400">
                                                    {certFile ? certFile.name : 'Clique ou arraste o certificado .p12'}
                                                </p>
                                            </div>
                                        </div>
                                    </div>

                                    <button
                                        disabled={savingSettings}
                                        className="w-full py-5 bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 text-white rounded-2xl font-black uppercase tracking-widest text-xs transition-all shadow-xl shadow-indigo-600/20"
                                    >
                                        {savingSettings ? 'Salvando...' : 'Salvar Configurações Mestre'}
                                    </button>
                                </form>
                            </div>

                            {/* Guia de Instruções */}
                            <div className="space-y-8">
                                <div className="bg-gradient-to-br from-amber-500/10 to-transparent border border-amber-500/20 rounded-[3rem] p-10">
                                    <div className="w-12 h-12 rounded-2xl bg-amber-500/10 flex items-center justify-center text-amber-500 mb-6">
                                        <Icon name="lightbulb" size={24} />
                                    </div>
                                    <h3 className="text-2xl font-black text-white italic tracking-tighter mb-4 uppercase">Como integrar?</h3>
                                    <p className="text-slate-400 text-sm leading-relaxed mb-6 font-medium">Siga nosso guia mestre para obter as credenciais de API Pix diretamente no portal da Efí Pay.</p>

                                    <ul className="space-y-4 mb-8">
                                        {[
                                            'Acesse API > Minhas Aplicações na Efí',
                                            'Crie uma aplicação do tipo "API Pix"',
                                            'Gere os certificados de Homologação/Produção',
                                            'Copie o Client ID e Secret para este formulário'
                                        ].map((step, i) => (
                                            <li key={i} className="flex items-center gap-3 text-xs font-bold text-slate-300">
                                                <div className="w-5 h-5 rounded-full bg-white/5 flex items-center justify-center text-[10px] text-amber-500">{i + 1}</div>
                                                {step}
                                            </li>
                                        ))}
                                    </ul>

                                    <a
                                        href="https://dev.efipay.com.br/docs/api-pix/credenciais"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-2 text-xs font-black text-amber-500 uppercase tracking-widest hover:gap-4 transition-all"
                                    >
                                        Ver Guia Completo <Icon name="arrow_forward" size={16} />
                                    </a>
                                </div>

                                <div className="bg-slate-900/40 border border-white/5 rounded-[3rem] p-10 flex items-center gap-6">
                                    <div className="w-16 h-16 rounded-3xl bg-emerald-500/10 flex items-center justify-center text-emerald-500 shrink-0">
                                        <Icon name="verified_user" size={32} />
                                    </div>
                                    <div>
                                        <h4 className="text-white font-black uppercase tracking-tighter italic">Segurança Ativada</h4>
                                        <p className="text-slate-500 text-xs font-medium">Suas credenciais ficam no seu servidor. O Client Secret não é exibido depois de salvo.</p>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </main>
        </div>
    );
};
