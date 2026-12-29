import React, { useState, useEffect } from 'react';
import { authFetch, getApiUrl } from '../../services/api';
import { Icon } from '../ui/Icon';
import { useSocket } from '../../hooks/useSocket';

interface Session {
    id: string;
    name: string;
    status: string;
    config: any;
}

interface SessionSelectorProps {
    onSelect: (session: Session | null) => void;
    selectedId?: string;
    label?: string;
}

export const SessionSelector: React.FC<SessionSelectorProps> = ({
    onSelect,
    selectedId,
    label = 'Selecione a Conexão (Bot)'
}) => {
    const [sessions, setSessions] = useState<Session[]>([]);
    const [loading, setLoading] = useState(true);

    const fetchSessions = async () => {
        try {
            // Helper function to safely get API URL
            const response = await authFetch(getApiUrl('/api/sessions'));
            if (response.ok) {
                const data = await response.json();
                setSessions(data);
                setLoading(false);
            }
        } catch (error) {
            console.error('Error fetching sessions:', error);
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchSessions();
    }, []);

    useSocket({
        events: {
            'sessions-update': (updatedSessions: Session[]) => {
                setSessions(updatedSessions);
                setLoading(false);
            },
            sessions: (updatedSessions: Session[]) => {
                setSessions(updatedSessions);
                setLoading(false);
            }
        }
    });

    const handleChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        const sessionId = e.target.value;
        const session = sessions.find((s) => s.id === sessionId) || null;
        onSelect(session);
    };

    return (
        <div className="bg-card-bg dark:bg-dark-card-bg p-4 rounded-xl border border-border-color dark:border-dark-border-color mb-6 shadow-sm">
            <label className="block text-sm font-medium text-text-secondary dark:text-dark-text-secondary mb-2 flex items-center gap-2">
                <Icon name="dns" className="text-primary dark:text-dark-primary" />
                {label}
            </label>
            <div className="relative">
                <select
                    value={selectedId || ''}
                    onChange={handleChange}
                    className="w-full appearance-none bg-secondary dark:bg-dark-secondary border border-border-color dark:border-dark-border-color text-text-color dark:text-dark-text-color rounded-lg px-4 py-3 pr-10 focus:ring-2 focus:ring-primary focus:border-transparent outline-none transition-all"
                    disabled={loading}
                >
                    <option value="">{loading ? 'Carregando conexões...' : 'Selecione uma conexão...'}</option>
                    {sessions.map((s) => (
                        <option key={s.id} value={s.id}>
                            {s.status === 'connected' ? '🟢' : '🔴'} {s.name || s.id} ({s.id})
                        </option>
                    ))}
                </select>
                <div className="absolute inset-y-0 right-0 flex items-center px-4 pointer-events-none text-text-secondary">
                    <Icon name="expand_more" />
                </div>
            </div>
            {sessions.length === 0 && !loading && (
                <p className="text-xs text-red-500 mt-2">
                    Nenhuma conexão encontrada. Vá em "Conexões" para criar uma.
                </p>
            )}
        </div>
    );
};
