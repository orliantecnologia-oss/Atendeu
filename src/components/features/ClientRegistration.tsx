import React, { useState, useEffect } from 'react';
import { authFetch, getApiUrl } from '../../services/api';
import { useSocket } from '../../hooks/useSocket';
import { Icon } from '../ui/Icon';

interface Session {
    id: string;
    name: string;
    status: {
        connected: boolean;
        qr: string | null;
    };
    config: any;
}

const ClientRegistrationContent = ({ session }: { session: any }) => {
    const [name, setName] = useState('');
    const [phone, setPhone] = useState('');
    const [email, setEmail] = useState('');
    const [tags, setTags] = useState<string[]>([]);
    const [currentTag, setCurrentTag] = useState('');
    const [addToKanban, setAddToKanban] = useState(true);
    const [loading, setLoading] = useState(false);
    const [success, setSuccess] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [availableTags, setAvailableTags] = useState<string[]>([]);

    useEffect(() => {
        if (session?.id) {
            fetchTags();
        }
    }, [session]);

    const fetchTags = async () => {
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

    const handleAddTag = () => {
        if (currentTag && !tags.includes(currentTag)) {
            setTags([...tags, currentTag]);
            setCurrentTag('');
        }
    };

    const handleRemoveTag = (tagToRemove: string) => {
        setTags(tags.filter((t) => t !== tagToRemove));
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setError(null);
        setSuccess(null);

        try {
            const res = await authFetch(getApiUrl(`/api/sessions/${session.id}/leads/manual`), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name, phone, email, tags, addToKanban })
            });

            if (res.ok) {
                setSuccess('Cliente adicionado com sucesso!');
                setName('');
                setPhone('');
                setEmail('');
                setTags([]);
                setAddToKanban(true);
                fetchTags(); // Refresh tags
                setTimeout(() => setSuccess(null), 3000);
            } else {
                const data = await res.json();
                setError(data.error || 'Erro ao cadastrar cliente.');
            }
        } catch (err) {
            setError('Erro de conexão ao cadastrar.');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="flex h-full bg-[#f8fafc] dark:bg-[#0b1120] relative overflow-hidden -m-4 sm:-m-6">
            {/* Left Side: Form */}
            <div className="w-full lg:w-3/5 xl:w-1/2 p-8 lg:p-12 overflow-y-auto custom-scrollbar flex flex-col justify-center">
                <div className="max-w-xl mx-auto w-full">
                    <div className="mb-10 animate-fade-in-down">
                        <div className="flex items-center gap-3 mb-2">
                            <div className="bg-gradient-to-br from-blue-500 to-indigo-600 p-2.5 rounded-xl text-white shadow-lg shadow-blue-500/30">
                                <Icon name="person_add" size={24} />
                            </div>
                            <h1 className="text-3xl font-black text-gray-900 dark:text-white tracking-tight">
                                Novo Cliente
                            </h1>
                        </div>
                        <p className="text-gray-500 dark:text-gray-400 text-lg ml-1">
                            Preencha os detalhes para criar um novo registro no CRM.
                        </p>
                    </div>

                    <form onSubmit={handleSubmit} className="space-y-6 animate-fade-in-up">
                        {success && (
                            <div className="p-4 bg-green-500/10 border border-green-500/20 text-green-600 dark:text-green-400 rounded-2xl flex items-center gap-3 font-bold animate-pulse">
                                <Icon name="check_circle" size={24} /> {success}
                            </div>
                        )}
                        {error && (
                            <div className="p-4 bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 rounded-2xl flex items-center gap-3 font-bold animate-shake">
                                <Icon name="error" size={24} /> {error}
                            </div>
                        )}

                        <div className="space-y-4">
                            <div className="group">
                                <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2 ml-1">
                                    Nome Completo
                                </label>
                                <div className="relative transition-all duration-300 transform group-focus-within:-translate-y-1">
                                    <div className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-primary transition-colors">
                                        <Icon name="badge" size={20} />
                                    </div>
                                    <input
                                        type="text"
                                        required
                                        value={name}
                                        onChange={(e) => setName(e.target.value)}
                                        className="w-full pl-12 pr-4 py-4 rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#1e293b] text-gray-900 dark:text-white outline-none focus:ring-4 focus:ring-primary/20 focus:border-primary transition-all shadow-sm font-medium text-lg placeholder:text-gray-400"
                                        placeholder="Ex: Ana Souza"
                                    />
                                </div>
                            </div>

                            <div className="group">
                                <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2 ml-1">
                                    WhatsApp
                                </label>
                                <div className="relative transition-all duration-300 transform group-focus-within:-translate-y-1">
                                    <div className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-green-500 transition-colors">
                                        <Icon name="smartphone" size={20} />
                                    </div>
                                    <input
                                        type="text"
                                        required
                                        value={phone}
                                        onChange={(e) => setPhone(e.target.value)}
                                        className="w-full pl-12 pr-4 py-4 rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#1e293b] text-gray-900 dark:text-white outline-none focus:ring-4 focus:ring-green-500/20 focus:border-green-500 transition-all shadow-sm font-mono text-lg placeholder:text-gray-400"
                                        placeholder="5511999999999"
                                    />
                                </div>
                            </div>

                            <div className="group">
                                <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2 ml-1">
                                    Email <span className="text-gray-400 font-normal text-xs">(Opcional)</span>
                                </label>
                                <div className="relative transition-all duration-300 transform group-focus-within:-translate-y-1">
                                    <div className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-primary transition-colors">
                                        <Icon name="mail" size={20} />
                                    </div>
                                    <input
                                        type="email"
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                        className="w-full pl-12 pr-4 py-4 rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#1e293b] text-gray-900 dark:text-white outline-none focus:ring-4 focus:ring-primary/20 focus:border-primary transition-all shadow-sm font-medium text-lg placeholder:text-gray-400"
                                        placeholder="ana@email.com"
                                    />
                                </div>
                            </div>
                        </div>

                        <div className="space-y-2">
                            <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 ml-1">
                                Tags
                            </label>
                            <div className="flex gap-2">
                                <input
                                    type="text"
                                    value={currentTag}
                                    onChange={(e) => setCurrentTag(e.target.value)}
                                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddTag())}
                                    className="flex-1 px-4 py-3 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#1e293b] text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-primary/50 transition-all font-medium"
                                    placeholder="Adicionar tag..."
                                />
                                <button
                                    type="button"
                                    onClick={handleAddTag}
                                    className="px-5 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-xl text-gray-700 dark:text-white font-bold transition-colors"
                                >
                                    <Icon name="add" />
                                </button>
                            </div>

                            {/* Suggestions Area */}
                            {availableTags.length > 0 && (
                                <div className="flex flex-wrap gap-2 pt-2">
                                    {availableTags
                                        .filter((t) => !tags.includes(t))
                                        .slice(0, 5)
                                        .map((tag) => (
                                            <button
                                                key={tag}
                                                type="button"
                                                onClick={() => setTags([...tags, tag])}
                                                className="text-xs px-2 py-1 bg-gray-100 dark:bg-gray-800 rounded-md text-gray-500 hover:text-primary hover:bg-primary/5 transition-colors"
                                            >
                                                #{tag}
                                            </button>
                                        ))}
                                </div>
                            )}
                        </div>

                        <div className="pt-4">
                            <button
                                type="submit"
                                disabled={loading}
                                className="w-full py-5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-2xl font-black text-xl shadow-xl shadow-blue-600/20 hover:shadow-blue-600/40 transition-all transform hover:-translate-y-1 active:translate-y-0 flex items-center justify-center gap-3 disabled:opacity-70 disabled:cursor-not-allowed"
                            >
                                {loading ? <Icon name="refresh" className="animate-spin" /> : <Icon name="save" />}
                                CADASTRAR AGORA
                            </button>
                        </div>
                    </form>
                </div>
            </div>

            {/* Right Side: Live Preview (Only Visible on Large Screens) */}
            <div className="hidden lg:flex w-2/5 xl:w-1/2 bg-gray-50 dark:bg-[#0f172a] border-l border-gray-200 dark:border-gray-800 items-center justify-center p-12 relative overflow-hidden">
                {/* Background Decoration */}
                <div className="absolute inset-0 bg-grid-pattern opacity-[0.03] dark:opacity-[0.05]"></div>
                <div className="absolute top-1/4 right-10 w-64 h-64 bg-primary/20 rounded-full blur-3xl animate-pulse delay-1000"></div>
                <div className="absolute bottom-1/4 left-10 w-96 h-96 bg-blue-500/10 rounded-full blur-3xl animate-pulse"></div>

                <div className="relative z-10 w-full max-w-sm">
                    <h3 className="text-center text-gray-400 dark:text-gray-500 font-bold uppercase tracking-widest text-xs mb-8">
                        Pré-visualização do Card
                    </h3>

                    {/* The Card */}
                    <div className="bg-white dark:bg-[#1e293b] p-6 rounded-2xl shadow-2xl border border-gray-100 dark:border-gray-700 transform rotate-[-2deg] hover:rotate-0 transition-transform duration-500 cursor-default">
                        <div className="flex items-start justify-between mb-4">
                            <div className="flex items-center gap-4">
                                <div className="w-12 h-12 rounded-full bg-gradient-to-br from-blue-100 to-indigo-100 dark:from-blue-900/50 dark:to-indigo-900/50 flex items-center justify-center text-blue-600 dark:text-blue-400 font-black text-xl border border-blue-200 dark:border-blue-800">
                                    {name ? name[0].toUpperCase() : '?'}
                                </div>
                                <div>
                                    <h4 className="font-bold text-lg text-gray-900 dark:text-white line-clamp-1">
                                        {name || 'Nome do Cliente'}
                                    </h4>
                                    <p className="text-xs text-gray-400 font-mono">{phone || '55000000000'}</p>
                                </div>
                            </div>
                            <div className="flex flex-col items-end gap-1">
                                {addToKanban ? (
                                    <span className="px-2 py-0.5 bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400 text-[10px] font-bold rounded uppercase">
                                        KANBAN
                                    </span>
                                ) : (
                                    <span className="px-2 py-0.5 bg-gray-100 dark:bg-gray-800 text-gray-500 text-[10px] font-bold rounded uppercase">
                                        ARQUIVAR
                                    </span>
                                )}
                            </div>
                        </div>

                        <div className="space-y-3 mb-6">
                            {email && (
                                <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
                                    <Icon name="mail" size={16} /> {email}
                                </div>
                            )}
                            <div className="p-3 bg-gray-50 dark:bg-gray-800/50 rounded-xl text-sm text-gray-500 dark:text-gray-400 italic border border-gray-100 dark:border-gray-700/50">
                                "Cliente cadastrado manualmente via painel."
                            </div>
                        </div>

                        {/* Tag Cloud Preview */}
                        <div className="flex flex-wrap gap-2 min-h-[30px]">
                            {tags.length > 0 ? (
                                tags.map((tag) => (
                                    <span
                                        key={tag}
                                        className="px-2 py-1 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 text-xs font-bold rounded-lg border border-blue-100 dark:border-blue-900/30"
                                    >
                                        #{tag}
                                    </span>
                                ))
                            ) : (
                                <span className="text-xs text-gray-300 italic">Sem tags...</span>
                            )}
                        </div>

                        <div className="mt-6 pt-4 border-t border-gray-100 dark:border-gray-700 flex justify-between items-center text-xs text-gray-400">
                            <span className="flex items-center gap-1">
                                <Icon name="schedule" size={12} /> Hoje
                            </span>
                            <span className="font-bold text-gray-300">ID: Preview</span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export const ClientRegistration: React.FC = () => {
    // Basic session management to support standalone usage
    const [sessions, setSessions] = useState<Session[]>([]);

    const fetchSessions = async () => {
        try {
            const res = await authFetch(getApiUrl('/api/sessions'));
            if (res.ok) {
                const data: Session[] = await res.json();
                setSessions(data);
            }
        } catch (error) {
            console.error('Error loading sessions:', error);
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
            },
            configUpdated: ({ sessionId, config }: any) => {
                setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, ...config } : s)));
            }
        }
    });

    // Use the first connected session or the first one available, or null
    const activeSession = sessions.find((s) => s.status.connected) || sessions[0];

    if (!activeSession) {
        return (
            <div className="flex h-full flex-col items-center justify-center bg-[#f8fafc] dark:bg-[#0b1120] text-gray-500 p-8 text-center -m-8">
                <div className="w-20 h-20 bg-gray-100 dark:bg-gray-800 rounded-3xl flex items-center justify-center mb-6">
                    <Icon name="link_off" size={40} className="opacity-50" />
                </div>
                <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">Nenhuma conta conectada</h2>
                <p className="max-w-md">
                    Por favor, conecte pelo menos um bot no menu "Conexões" para utilizar o cadastro de clientes.
                </p>
            </div>
        );
    }

    return <ClientRegistrationContent session={activeSession} />;
};
