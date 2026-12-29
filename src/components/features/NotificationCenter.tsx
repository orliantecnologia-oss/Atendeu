import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Icon } from '../ui/Icon';
import { useSocket } from '../../hooks/useSocket';

export interface Notification {
    id: string;
    type: 'info' | 'success' | 'warning' | 'error' | 'order' | 'lead' | 'message';
    title: string;
    body: string;
    timestamp: Date;
    read: boolean;
    actionLabel?: string;
    actionTab?: string;
}

const NOTIFICATION_ICONS: Record<string, { icon: string; color: string; bg: string }> = {
    info: { icon: 'info', color: '#3B82F6', bg: 'rgba(59,130,246,0.1)' },
    success: { icon: 'check_circle', color: '#10B981', bg: 'rgba(16,185,129,0.1)' },
    warning: { icon: 'warning', color: '#F59E0B', bg: 'rgba(245,158,11,0.1)' },
    error: { icon: 'error', color: '#EF4444', bg: 'rgba(239,68,68,0.1)' },
    order: { icon: 'shopping_bag', color: '#F97316', bg: 'rgba(249,115,22,0.1)' },
    lead: { icon: 'person_add', color: '#8B5CF6', bg: 'rgba(139,92,246,0.1)' },
    message: { icon: 'chat_bubble', color: '#06B6D4', bg: 'rgba(6,182,212,0.1)' }
};

const MAX_NOTIFICATIONS = 50;

export const NotificationCenter: React.FC = () => {
    const [notifications, setNotifications] = useState<Notification[]>([]);
    const [isOpen, setIsOpen] = useState(false);
    const panelRef = useRef<HTMLDivElement>(null);

    const addNotification = useCallback((notif: Omit<Notification, 'id' | 'timestamp' | 'read'>) => {
        const newNotif: Notification = {
            ...notif,
            id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            timestamp: new Date(),
            read: false,
        };
        setNotifications(prev => [newNotif, ...prev].slice(0, MAX_NOTIFICATIONS));
    }, []);

    // Listen for real-time events
    useSocket({
        events: {
            newOrder: (_data: any) => {
                addNotification({ type: 'order', title: 'Novo Pedido', body: `Pedido recebido de ${_data?.order?.lead_name || 'cliente'}`, actionTab: 'orders' });
            },
            newLead: (_data: any) => {
                addNotification({ type: 'lead', title: 'Novo Lead', body: `${_data?.name || 'Lead'} captado`, actionTab: 'leads' });
            },
            messageReceived: (_data: any) => {
                addNotification({ type: 'message', title: 'Nova Mensagem', body: `Mensagem de ${_data?.from || 'contato'}`, actionTab: 'live-chat' });
            },
            broadcastCompleted: (_data: any) => {
                addNotification({ type: 'success', title: 'Disparo Concluído', body: `Campanha "${_data?.name || ''}" finalizada` });
            },
            sessionDisconnected: (_data: any) => {
                addNotification({ type: 'error', title: 'Bot Desconectado', body: `Sessão "${_data?.name || ''}" perdeu conexão`, actionTab: 'whatsapp-bot' });
            }
        }
    });

    // Close on click outside
    useEffect(() => {
        const handler = (e: MouseEvent) => {
            if (panelRef.current && !panelRef.current.contains(e.target as Node)) setIsOpen(false);
        };
        if (isOpen) document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, [isOpen]);

    const unreadCount = notifications.filter(n => !n.read).length;

    const markAllRead = () => {
        setNotifications(prev => prev.map(n => ({ ...n, read: true })));
    };

    const markRead = (id: string) => {
        setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));
    };

    const clearAll = () => setNotifications([]);

    const handleAction = (notif: Notification) => {
        markRead(notif.id);
        if (notif.actionTab) {
            window.dispatchEvent(new CustomEvent('navigate-to-tab', { detail: notif.actionTab }));
        }
        setIsOpen(false);
    };

    const timeAgo = (date: Date): string => {
        const diff = Date.now() - date.getTime();
        const mins = Math.floor(diff / 60000);
        if (mins < 1) return 'agora';
        if (mins < 60) return `${mins}min`;
        const hours = Math.floor(mins / 60);
        if (hours < 24) return `${hours}h`;
        return `${Math.floor(hours / 24)}d`;
    };

    return (
        <div ref={panelRef} className="relative">
            {/* Bell Button */}
            <button
                onClick={() => setIsOpen(!isOpen)}
                className="relative p-2 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors group"
                aria-label="Notificações"
            >
                <Icon name="notifications" size={22} className="text-gray-500 dark:text-gray-400 group-hover:text-primary transition-colors" />
                {unreadCount > 0 && (
                    <span className="absolute -top-0.5 -right-0.5 w-5 h-5 bg-red-500 text-white text-[10px] font-black rounded-full flex items-center justify-center ring-2 ring-white dark:ring-gray-900 animate-bounce">
                        {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                )}
            </button>

            {/* Panel */}
            {isOpen && (
                <div className="absolute right-0 top-full mt-3 w-[380px] max-h-[480px] bg-white dark:bg-[#1e293b] rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-700 z-50 flex flex-col overflow-hidden animate-in slide-in-from-top-2">
                    {/* Header */}
                    <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-gray-800">
                        <div className="flex items-center gap-3">
                            <h3 className="font-bold text-lg text-gray-800 dark:text-white">Notificações</h3>
                            {unreadCount > 0 && (
                                <span className="px-2 py-0.5 bg-primary/10 text-primary text-xs font-bold rounded-full">{unreadCount}</span>
                            )}
                        </div>
                        <div className="flex items-center gap-2">
                            {unreadCount > 0 && (
                                <button onClick={markAllRead} className="text-xs text-primary hover:underline font-medium">Ler tudo</button>
                            )}
                            {notifications.length > 0 && (
                                <button onClick={clearAll} className="text-xs text-gray-400 hover:text-red-500 transition-colors"><Icon name="delete_sweep" size={16} /></button>
                            )}
                        </div>
                    </div>

                    {/* List */}
                    <div className="flex-1 overflow-y-auto custom-scrollbar">
                        {notifications.length === 0 ? (
                            <div className="flex flex-col items-center justify-center py-12 text-gray-400 gap-3">
                                <Icon name="notifications_none" size={40} className="opacity-30" />
                                <p className="text-sm">Nenhuma notificação</p>
                            </div>
                        ) : (
                            notifications.map(notif => {
                                const config = NOTIFICATION_ICONS[notif.type];
                                return (
                                    <button
                                        key={notif.id}
                                        onClick={() => handleAction(notif)}
                                        className={`w-full text-left flex gap-3 px-5 py-3.5 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors border-b border-gray-50 dark:border-gray-800/50 ${!notif.read ? 'bg-primary/[0.03]' : ''}`}
                                    >
                                        <div className="mt-0.5 w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0" style={{ backgroundColor: config.bg, color: config.color }}>
                                            <Icon name={config.icon} size={18} />
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <div className="flex items-start justify-between gap-2">
                                                <p className={`text-sm font-bold truncate ${!notif.read ? 'text-gray-800 dark:text-white' : 'text-gray-500 dark:text-gray-400'}`}>{notif.title}</p>
                                                <span className="text-[10px] text-gray-400 flex-shrink-0 mt-0.5">{timeAgo(notif.timestamp)}</span>
                                            </div>
                                            <p className="text-xs text-gray-500 truncate mt-0.5">{notif.body}</p>
                                            {notif.actionTab && !notif.read && (
                                                <span className="inline-flex items-center gap-1 text-[10px] text-primary font-bold mt-1.5 uppercase tracking-wider">
                                                    <Icon name="arrow_forward" size={10} /> Ver detalhes
                                                </span>
                                            )}
                                        </div>
                                        {!notif.read && <div className="w-2 h-2 rounded-full bg-primary flex-shrink-0 mt-2 animate-pulse" />}
                                    </button>
                                );
                            })
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};
