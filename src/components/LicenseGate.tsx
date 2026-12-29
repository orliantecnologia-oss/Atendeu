import React, { useState, useEffect } from 'react';
import { Icon } from './ui/Icon';
import { LandingPage } from './LandingPage';
import { authFetch, getApiUrl, getToken } from '../services/api';

interface LicenseGateProps {
    children: React.ReactNode;
}

const saveAccount = (user: { isAdmin: boolean }, trialEndsAt: number | null) => {
    localStorage.setItem('@multbot_user', JSON.stringify(user));
    if (user.isAdmin) {
        localStorage.setItem('@multbot_admin_logged', 'true');
        localStorage.removeItem('@multbot_trial_ends');
        return;
    }
    localStorage.removeItem('@multbot_admin_logged');
    if (trialEndsAt) localStorage.setItem('@multbot_trial_ends', String(trialEndsAt));
};

export const LicenseGate: React.FC<LicenseGateProps> = ({ children }) => {
    const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
    const [loading, setLoading] = useState(true);
    const [viewMode, setViewMode] = useState<'landing' | 'login' | 'register'>('landing');

    // Form State
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');

    const [activating, setActivating] = useState(false);
    const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

    useEffect(() => {
        // Redirecionamento Automático para Login se for URL Admin
        if (window.location.hash === '#admin') setViewMode('login');

        const restore = async () => {
            if (getToken()) {
                try {
                    const res = await authFetch(getApiUrl('/api/auth/me'));
                    if (res.ok) {
                        const data = await res.json();
                        saveAccount(data.user, data.trial_ends_at);
                    }
                } catch {
                    // Servidor ainda subindo (comum no desktop): usa os dados salvos.
                }
            }
            setIsAuthenticated(!!getToken());
            setLoading(false);
        };
        restore();
    }, []);

    const handleAuth = async (e: React.FormEvent, type: 'login' | 'register') => {
        e.preventDefault();

        if (!email.trim() || !password.trim() || (type === 'register' && !name.trim())) {
            setFeedback({ type: 'error', message: 'Preencha todos os campos.' });
            return;
        }

        setActivating(true);
        setFeedback(null);

        try {
            const url = `${getApiUrl('/api/auth')}/${type}`;
            const payload = type === 'register' ? { name, email, password } : { email, password };

            const response = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            const data = await response.json();

            if (!response.ok) {
                setFeedback({ type: 'error', message: data.error || 'Erro na autenticação' });
            } else {
                localStorage.setItem('@multbot_token', data.token);
                saveAccount(data.user, data.trial_ends_at);
                if (data.user.isAdmin) window.location.hash = '#admin';

                setFeedback({ type: 'success', message: type === 'register' ? 'Conta criada! Bem-vindo(a).' : 'Acesso Autorizado!' });
                setTimeout(() => setIsAuthenticated(true), 800);
            }
        } catch (err) {
            setFeedback({ type: 'error', message: 'Erro de conexão com o servidor.' });
        } finally {
            setActivating(false);
        }
    };

    if (loading) {
        return (
            <div className="fixed inset-0 bg-[#020617] flex items-center justify-center z-[9999]">
                <div className="animate-spin w-8 h-8 border-4 border-emerald-500/30 border-t-emerald-500 rounded-full" />
            </div>
        );
    }

    if (isAuthenticated) {
        return <>{children}</>;
    }

    if (viewMode === 'landing') {
        return <LandingPage onLogin={() => setViewMode('login')} onRegister={() => setViewMode('register')} />;
    }

    // Modal de Login/Registro
    return (
        <div className="fixed inset-0 z-[9999] bg-[#020617] flex items-center justify-center overflow-hidden">
            <div className="absolute inset-0 overflow-hidden pointer-events-none">
                <div className="absolute top-1/4 -left-32 w-96 h-96 rounded-full bg-emerald-600/10 blur-3xl animate-pulse" />
                <div className="absolute bottom-1/4 -right-32 w-96 h-96 rounded-full bg-blue-500/10 blur-3xl animate-pulse" style={{ animationDelay: '1s' }} />
            </div>

            <div className="relative w-full max-w-md mx-4 animate-fade-in-up">
                <div className="absolute top-4 left-4 z-50">
                    <button
                        onClick={() => setViewMode('landing')}
                        className="group flex items-center gap-2 text-sm font-bold text-slate-400 hover:text-white bg-[#0f172a]/80 backdrop-blur-md px-5 py-2.5 rounded-xl border border-white/10 shadow-xl hover:bg-white/5 hover:border-white/20 transition-all duration-300 hover:-translate-x-1"
                    >
                        <Icon name="arrow_back" size={18} className="text-emerald-500 group-hover:-translate-x-1 transition-transform" />
                        Voltar
                    </button>
                </div>

                <div className="relative bg-[#0F172A]/95 backdrop-blur-xl rounded-[2rem] border border-white/10 shadow-2xl p-8 sm:p-10 mt-12">
                    <div className="text-center mb-8">
                        <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-br from-emerald-500 to-green-600 shadow-lg shadow-emerald-500/25 mb-4">
                            <Icon name={viewMode === 'login' ? 'login' : 'person_add'} className="text-white" size={32} />
                        </div>
                        <h1 className="text-2xl font-black text-white mb-1">
                            {viewMode === 'login' ? 'Bem-vindo de volta' : 'Crie sua Conta'}
                        </h1>
                        <p className="text-sm text-slate-400">
                            {viewMode === 'login' ? 'Acesse seu painel Multi Bot AI' : 'Comece seu Teste Grátis de 24 Horas'}
                        </p>
                    </div>

                    <form onSubmit={(e) => handleAuth(e, viewMode)} className="space-y-4">
                        {viewMode === 'register' && (
                            <div>
                                <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1">Seu Nome ou Empresa</label>
                                <div className="relative">
                                    <div className="absolute inset-y-0 left-0 pl-4 flex items-center"><Icon name="storefront" size={18} className="text-slate-500" /></div>
                                    <input
                                        type="text" value={name} onChange={e => setName(e.target.value)}
                                        className="w-full bg-[#020617] border border-white/10 rounded-xl pl-11 pr-4 py-3.5 text-sm text-white outline-none focus:border-emerald-500/50 focus:ring-1 focus:ring-emerald-500/50"
                                        placeholder="João Silva / Minha Loja" required
                                    />
                                </div>
                            </div>
                        )}

                        <div>
                            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1">E-mail</label>
                            <div className="relative">
                                <div className="absolute inset-y-0 left-0 pl-4 flex items-center"><Icon name="mail" size={18} className="text-slate-500" /></div>
                                <input
                                    type="email" value={email} onChange={e => setEmail(e.target.value)}
                                    className="w-full bg-[#020617] border border-white/10 rounded-xl pl-11 pr-4 py-3.5 text-sm text-white outline-none focus:border-emerald-500/50 focus:ring-1 focus:ring-emerald-500/50"
                                    placeholder="seu@email.com" required
                                />
                            </div>
                        </div>

                        <div>
                            <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1">Senha</label>
                            <div className="relative">
                                <div className="absolute inset-y-0 left-0 pl-4 flex items-center"><Icon name="lock" size={18} className="text-slate-500" /></div>
                                <input
                                    type="password" value={password} onChange={e => setPassword(e.target.value)}
                                    className="w-full bg-[#020617] border border-white/10 rounded-xl pl-11 pr-4 py-3.5 text-sm text-white outline-none focus:border-emerald-500/50 focus:ring-1 focus:ring-emerald-500/50"
                                    placeholder="••••••••" required
                                />
                            </div>
                        </div>

                        {feedback && (
                            <div className={`p-4 rounded-xl border text-sm flex items-start gap-3 animate-fade-in-up ${feedback.type === 'success' ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400' : 'bg-red-500/10 border-red-500/20 text-red-400'}`}>
                                <Icon name={feedback.type === 'success' ? 'check_circle' : 'error'} size={20} className="shrink-0 mt-0.5" />
                                <span>{feedback.message}</span>
                            </div>
                        )}

                        <button
                            type="submit" disabled={activating}
                            className="w-full py-4 mt-4 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-bold flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                        >
                            {activating ? <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <Icon name={viewMode === 'login' ? 'login' : 'check'} size={20} />}
                            {viewMode === 'login' ? 'Acessar Sistema' : 'Criar Conta e Iniciar Teste (1 Dia)'}
                        </button>
                        {viewMode === 'register' && (
                            <p className="text-center text-[10.5px] text-slate-500 mt-2 flex items-center justify-center gap-1.5 font-medium">
                                <Icon name="info" size={12} /> Apenas uma conta de Teste é permitida por dispositivo (IP Limitado).
                            </p>
                        )}                    </form>

                    <div className="mt-8 text-center border-t border-white/5 pt-6">
                        {viewMode === 'login' ? (
                            <p className="text-sm text-slate-400">
                                Não tem uma conta? <button onClick={() => setViewMode('register')} className="text-emerald-400 font-bold hover:underline">Teste Grátis</button>
                            </p>
                        ) : (
                            <p className="text-sm text-slate-400">
                                Já possui conta? <button onClick={() => setViewMode('login')} className="text-emerald-400 font-bold hover:underline">Fazer Login</button>
                            </p>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};
