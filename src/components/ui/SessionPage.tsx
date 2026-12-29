import React from 'react';
import { useSessions } from '../../hooks/useSessions';
import { Icon } from './Icon';
import { Loading } from './Loading';

interface SessionPageProps {
    icon: string;
    title: string;
    description: string;
    children: (sessionId: string) => React.ReactNode;
}

export const cardClass = 'bg-white dark:bg-[#1e293b] rounded-2xl border border-gray-200 dark:border-gray-800 shadow-sm';
export const inputClass =
    'w-full rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 px-3 py-2 text-sm text-gray-800 dark:text-gray-100 outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:opacity-50';
export const primaryButton =
    'inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-white hover:opacity-90 transition-opacity disabled:opacity-50';
export const softButton =
    'inline-flex items-center justify-center gap-2 rounded-xl border border-gray-200 dark:border-gray-700 px-3 py-2 text-sm font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-white/5 transition-colors disabled:opacity-50';

/** Moldura das telas que trabalham com um bot por vez: cabeçalho, seletor e estados vazios. */
export const SessionPage: React.FC<SessionPageProps> = ({ icon, title, description, children }) => {
    const { sessions, sessionId, setSessionId, loading } = useSessions();

    return (
        <div className="max-w-6xl mx-auto space-y-5 animate-fade-in">
            <header className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                        <Icon name={icon} />
                    </div>
                    <div className="min-w-0">
                        <h1 className="text-xl font-bold text-gray-900 dark:text-white">{title}</h1>
                        <p className="text-sm text-gray-500 dark:text-gray-400">{description}</p>
                    </div>
                </div>
                {sessions.length > 1 && (
                    <select
                        aria-label="Bot"
                        value={sessionId}
                        onChange={(e) => setSessionId(e.target.value)}
                        className={`${inputClass} !w-auto max-w-full font-semibold`}
                    >
                        {sessions.map((s) => (
                            <option key={s.id} value={s.id}>
                                {s.name || s.id}
                            </option>
                        ))}
                    </select>
                )}
            </header>
            {loading ? (
                <Loading />
            ) : sessionId ? (
                <React.Fragment key={sessionId}>{children(sessionId)}</React.Fragment>
            ) : (
                <EmptyState icon="smartphone" title="Nenhum bot ainda" text="Crie um bot em Conexões para usar esta tela." />
            )}
        </div>
    );
};

export const EmptyState: React.FC<{ icon: string; title: string; text: string }> = ({ icon, title, text }) => (
    <div className={`${cardClass} p-10 text-center`}>
        <Icon name={icon} size={36} className="text-gray-300 dark:text-gray-600" />
        <h2 className="mt-2 font-bold text-gray-800 dark:text-gray-100">{title}</h2>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400 max-w-md mx-auto">{text}</p>
    </div>
);

export const Toggle: React.FC<{ checked: boolean; onChange: (value: boolean) => void; label: string }> = ({ checked, onChange, label }) => (
    <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative w-11 h-6 rounded-full shrink-0 transition-colors focus-visible:ring-2 focus-visible:ring-primary ${checked ? 'bg-primary' : 'bg-gray-300 dark:bg-gray-600'}`}
    >
        <span className={`absolute top-1 left-1 w-4 h-4 rounded-full bg-white transition-transform ${checked ? 'translate-x-5' : ''}`} />
    </button>
);
