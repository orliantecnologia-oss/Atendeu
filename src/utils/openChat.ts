const KEY = 'multbot:open-chat';

/** Abre o Chat Interno já na conversa indicada. */
export const openChat = (sessionId: string, chatId: string): void => {
    sessionStorage.setItem(KEY, JSON.stringify({ sessionId, chatId }));
    window.dispatchEvent(new CustomEvent('navigate-to-tab', { detail: 'live-chat' }));
};

/** Lido uma única vez, para uma visita futura ao chat não voltar à mesma conversa. */
export const takeRequestedChat = (): { sessionId: string; chatId: string } | null => {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    try {
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
};

export const timeAgo = (timestamp: number, now = Date.now()): string => {
    const minutes = Math.max(0, Math.round((now - timestamp) / 60000));
    if (minutes < 1) return 'agora';
    if (minutes < 60) return `${minutes} min`;
    if (minutes < 1440) return `${Math.floor(minutes / 60)} h`;
    const days = Math.floor(minutes / 1440);
    return days === 1 ? '1 dia' : `${days} dias`;
};
