import React, { useState, useEffect, useRef } from 'react';
import { useSocket } from '../../hooks/useSocket';
import { Icon } from '../ui/Icon';
import { authFetch, getApiUrl } from '../../services/api';
import { usePreferences } from '../../hooks/usePreferences';

interface Notification {
    id: string;
    type: 'order' | 'appointment' | 'reminder' | 'system';
    message: string;
    is_read: number;
    created_at: number;
}

const SOUNDS = {
    order: 'https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3', // Cash register
    appointment: 'https://assets.mixkit.co/active_storage/sfx/1359/1359-preview.mp3', // Bell
    reminder: 'https://assets.mixkit.co/active_storage/sfx/2358/2358-preview.mp3', // Ding
    system: 'https://assets.mixkit.co/active_storage/sfx/2358/2358-preview.mp3'
};

export const NotificationBell: React.FC<{ sessionId?: string }> = ({ sessionId }) => {
    const [notifications, setNotifications] = useState<Notification[]>([]);
    const [isOpen, setIsOpen] = useState(false);
    const { preferences } = usePreferences();
    const dropdownRef = useRef<HTMLDivElement>(null);

    const unreadCount = notifications.filter(n => !n.is_read).length;

    const playSound = (type: keyof typeof SOUNDS) => {
        if (!preferences.soundEnabled) return;
        const audio = new Audio(SOUNDS[type] || SOUNDS.system);
        audio.play().catch(e => console.error('Erro ao tocar som:', e));
    };

    const fetchNotifications = async () => {
        try {
            const url = sessionId
                ? getApiUrl(`/api/sessions/${sessionId}/notifications`)
                : getApiUrl('/api/notifications/unread');
            const res = await authFetch(url);
            if (res.ok) {
                const data = await res.json();
                setNotifications(data);
            }
        } catch (e) {
            console.error('Erro ao buscar notificações:', e);
        }
    };

    useEffect(() => {
        fetchNotifications();
    }, [sessionId]);

    useSocket({
        events: {
            notification: (notif: any) => {
                if (!sessionId || notif.sessionId === sessionId) {
                    setNotifications(prev => [notif, ...prev]);
                    playSound(notif.type as any);
                }
            },
            newLead: (data: any) => {
                const notif: Notification = {
                    id: `lead_${Date.now()}`,
                    type: 'system',
                    message: `Novo lead captado: ${data?.name || 'Cliente'}`,
                    is_read: 0,
                    created_at: Date.now()
                };
                setNotifications(prev => [notif, ...prev]);
                playSound('system');
            },
            messageReceived: (data: any) => {
                const notif: Notification = {
                    id: `msg_${Date.now()}`,
                    type: 'system',
                    message: `Nova mensagem de ${data?.from || 'contato'}`,
                    is_read: 0,
                    created_at: Date.now()
                };
                setNotifications(prev => [notif, ...prev]);
                // playSound('system'); // Opcional: Evitar barulho excessivo para mensagens
            }
        }
    });

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const markAsRead = async (id: string) => {
        try {
            await authFetch(getApiUrl(`/api/notifications/${id}/read`), { method: 'POST' });
            setNotifications(prev => prev.map(n => n.id === id ? { ...n, is_read: 1 } : n));
        } catch (e) {
            console.error('Erro ao marcar como lida:', e);
        }
    };

    const markAllAsRead = async () => {
        try {
            const url = sessionId
                ? getApiUrl(`/api/sessions/${sessionId}/notifications/read-all`)
                : getApiUrl('/api/notifications/read-all-global');
            await authFetch(url, { method: 'POST' });
            setNotifications(prev => prev.map(n => ({ ...n, is_read: 1 })));
        } catch (e) {
            console.error('Erro ao marcar todas como lidas:', e);
        }
    };

    const testSound = () => {
        playSound('appointment');
    };

    return (
        <div className="relative" ref={dropdownRef}>
            <button
                onClick={() => setIsOpen(!isOpen)}
                className={`
                    relative p-2 rounded-xl transition-all duration-200
                    ${unreadCount > 0 ? 'text-primary' : 'text-gray-500 dark:text-gray-400'}
                    hover:bg-gray-100 dark:hover:bg-white/5
                `}
            >
                <Icon name="notifications" size={24} />
                {unreadCount > 0 && (
                    <span className="absolute top-1.5 right-1.5 w-4 h-4 bg-primary text-white text-[10px] font-bold rounded-full flex items-center justify-center border-2 border-white dark:border-gray-900 animate-bounce">
                        {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                )}
            </button>

            {isOpen && (
                <div className="absolute right-0 mt-2 w-80 bg-white dark:bg-[#1e293b] rounded-2xl shadow-2xl border border-gray-100 dark:border-gray-800 z-50 overflow-hidden animate-fade-in">
                    <div className="p-4 border-b border-gray-100 dark:border-gray-800 flex justify-between items-center bg-gray-50/50 dark:bg-white/5">
                        <div className="flex items-center gap-2">
                            <h3 className="font-bold text-gray-800 dark:text-white uppercase text-[10px] tracking-widest">Notificações</h3>
                            <button
                                onClick={testSound}
                                className="p-1 text-gray-400 hover:text-indigo-500 transition-colors"
                                title="Testar Som de Alerta"
                            >
                                <Icon name="volume_up" size={14} />
                            </button>
                        </div>
                        {unreadCount > 0 && (
                            <button onClick={markAllAsRead} className="text-[10px] text-primary font-bold hover:underline">Limpar todas</button>
                        )}
                    </div>

                    <div className="max-h-96 overflow-y-auto custom-scrollbar">
                        {notifications.length === 0 ? (
                            <div className="p-8 text-center">
                                <Icon name="notifications_off" size={32} className="mx-auto mb-2 text-gray-300" />
                                <p className="text-xs text-gray-400">Nenhuma notificação por enquanto.</p>
                            </div>
                        ) : (
                            notifications.map(n => (
                                <div
                                    key={n.id}
                                    onClick={() => !n.is_read && markAsRead(n.id)}
                                    className={`
                                        p-4 border-b border-gray-50 dark:border-gray-800/50 flex gap-3 cursor-pointer transition-colors
                                        ${n.is_read === 0 ? 'bg-primary/5 hover:bg-primary/10' : 'hover:bg-gray-50 dark:hover:bg-white/5'}
                                    `}
                                >
                                    <div className={`
                                        w-10 h-10 rounded-full flex items-center justify-center shrink-0
                                        ${n.type === 'order' ? 'bg-orange-100 text-orange-600' :
                                            n.type === 'appointment' ? 'bg-indigo-100 text-indigo-600' :
                                                'bg-blue-100 text-blue-600'}
                                    `}>
                                        <Icon name={
                                            n.type === 'order' ? 'receipt_long' :
                                                n.type === 'appointment' ? 'calendar_today' :
                                                    'event_note'
                                        } size={20} />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <p className="text-sm text-gray-800 dark:text-gray-200 leading-tight mb-1">{n.message}</p>
                                        <span className="text-[10px] text-gray-400 capitalize">
                                            {new Date(n.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} • {n.type}
                                        </span>
                                    </div>
                                    {n.is_read === 0 && (
                                        <div className="w-2 h-2 rounded-full bg-primary mt-2" />
                                    )}
                                </div>
                            ))
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};
