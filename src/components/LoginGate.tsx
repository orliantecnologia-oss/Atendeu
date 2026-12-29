import React, { useEffect, useState } from 'react';
import { getToken, readError, setToken } from '../services/api';
import { Icon } from './ui/Icon';
import { inputClass, primaryButton } from './ui/SessionPage';

/** Entrada do painel: senha, ou o link de uso único criado por "multbot painel". */
export const LoginGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [logged, setLogged] = useState(!!getToken());
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);

    const enter = async (path: string, body: object) => {
        setBusy(true);
        setError('');
        try {
            const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
            if (!res.ok) return setError(await readError(res, 'Não foi possível entrar.'));
            setToken((await res.json()).token);
            setLogged(true);
        } catch {
            setError('O MultBot não respondeu. Confira se ele está ligado: multbot status');
        } finally {
            setBusy(false);
        }
    };

    useEffect(() => {
        const code = window.location.hash.match(/^#entrar=([\w-]+)$/)?.[1];
        if (!code) return;
        window.history.replaceState(null, '', window.location.pathname); // o código não fica no histórico
        enter('/api/auth/link', { code });
    }, []);

    if (logged) return <>{children}</>;
    return (
        <main className="min-h-full flex items-center justify-center p-4 bg-secondary dark:bg-dark-secondary">
            <form
                onSubmit={(e) => {
                    e.preventDefault();
                    enter('/api/auth/login', { password });
                }}
                className="w-full max-w-sm bg-white dark:bg-[#1e293b] border border-gray-200 dark:border-gray-800 rounded-2xl p-6 space-y-4"
            >
                <h1 className="text-xl font-bold flex items-center gap-2 text-gray-900 dark:text-white">
                    <Icon name="smart_toy" className="text-primary" /> MultBot
                </h1>
                <label className="block space-y-1 text-sm text-gray-700 dark:text-gray-200">
                    <span className="font-semibold">Senha</span>
                    <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
                </label>
                {error && (
                    <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                        {error}
                    </p>
                )}
                <button disabled={busy} className={`${primaryButton} w-full`}>
                    {busy ? 'Entrando...' : 'Entrar'}
                </button>
                <p className="text-xs text-gray-500 dark:text-gray-400">A senha inicial está no arquivo acesso.txt, na pasta .multbot. Para entrar sem ela, use o link de: multbot painel</p>
            </form>
        </main>
    );
};
