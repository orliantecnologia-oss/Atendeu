import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../services/api';

export interface SessionOption {
    id: string;
    name: string;
}

const LAST_KEY = '@multbot_last_session';

/** Lista os bots da conta e lembra qual foi escolhido por último. */
export const useSessions = () => {
    const [sessions, setSessions] = useState<SessionOption[]>([]);
    const [loading, setLoading] = useState(true);
    const [sessionId, setId] = useState('');

    useEffect(() => {
        let active = true;
        apiFetch<SessionOption[]>('/api/sessions')
            .then((data) => {
                if (!active) return;
                setSessions(data);
                const last = localStorage.getItem(LAST_KEY);
                setId(data.find((s) => s.id === last)?.id || data[0]?.id || '');
            })
            .catch((error) => console.error('Erro ao carregar bots:', error))
            .finally(() => active && setLoading(false));
        return () => {
            active = false;
        };
    }, []);

    const setSessionId = useCallback((id: string) => {
        localStorage.setItem(LAST_KEY, id);
        setId(id);
    }, []);

    return { sessions, sessionId, setSessionId, loading };
};
