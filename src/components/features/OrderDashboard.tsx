import React, { useState, useEffect } from 'react';
import { Icon } from '../ui/Icon';
import { useSocket } from '../../hooks/useSocket';
import { authFetch, getApiUrl } from '../../services/api';

interface Order {
    id: string;
    chat_id: string;
    lead_name: string;
    status: 'pending' | 'confirmed' | 'preparing' | 'delivering' | 'delivered' | 'cancelled';
    total: number;
    subtotal: number;
    delivery_fee: number;
    created_at: number;
    items: OrderItem[];
    payment_method?: string;
    delivery_address?: string;
}

interface OrderItem {
    id: number;
    product_name: string;
    variation_name?: string;
    quantity: number;
    unit_price: number;
}

// Status configuration with colors, icons and labels
const STATUS_CONFIG: Record<string, { label: string; icon: string; color: string; bgLight: string; bgDark: string; gradient: string }> = {
    pending: { label: 'Novo', icon: 'notifications_active', color: '#f59e0b', bgLight: 'bg-amber-50', bgDark: 'dark:bg-amber-900/15', gradient: 'from-amber-500 to-orange-500' },
    confirmed: { label: 'Confirmado', icon: 'thumb_up', color: '#3b82f6', bgLight: 'bg-blue-50', bgDark: 'dark:bg-blue-900/15', gradient: 'from-blue-500 to-indigo-500' },
    preparing: { label: 'Preparando', icon: 'soup_kitchen', color: '#8b5cf6', bgLight: 'bg-violet-50', bgDark: 'dark:bg-violet-900/15', gradient: 'from-violet-500 to-purple-500' },
    delivering: { label: 'Em Entrega', icon: 'delivery_dining', color: '#06b6d4', bgLight: 'bg-cyan-50', bgDark: 'dark:bg-cyan-900/15', gradient: 'from-cyan-500 to-blue-500' },
    delivered: { label: 'Entregue', icon: 'check_circle', color: '#10b981', bgLight: 'bg-emerald-50', bgDark: 'dark:bg-emerald-900/15', gradient: 'from-emerald-500 to-green-500' },
    cancelled: { label: 'Cancelado', icon: 'cancel', color: '#ef4444', bgLight: 'bg-red-50', bgDark: 'dark:bg-red-900/15', gradient: 'from-red-500 to-rose-500' }
};

const PAYMENT_ICONS: Record<string, { icon: string; label: string }> = {
    pix: { icon: 'qr_code_2', label: 'Pix' },
    credit: { icon: 'credit_card', label: 'Crédito' },
    debit: { icon: 'credit_card', label: 'Débito' },
    cash: { icon: 'payments', label: 'Dinheiro' },
    default: { icon: 'attach_money', label: 'N/I' }
};

// Timer component for order wait time
const WaitTimer: React.FC<{ createdAt: number }> = ({ createdAt }) => {
    const [elapsed, setElapsed] = useState('');
    const [urgency, setUrgency] = useState<'normal' | 'warning' | 'critical'>('normal');

    useEffect(() => {
        const update = () => {
            const diff = Date.now() - createdAt;
            const mins = Math.floor(diff / 60000);
            const hrs = Math.floor(mins / 60);

            if (hrs > 0) {
                setElapsed(`${hrs}h ${mins % 60}m`);
            } else {
                setElapsed(`${mins}m`);
            }

            if (mins > 45) setUrgency('critical');
            else if (mins > 20) setUrgency('warning');
            else setUrgency('normal');
        };
        update();
        const interval = setInterval(update, 30000);
        return () => clearInterval(interval);
    }, [createdAt]);

    const colors = {
        normal: 'text-gray-400',
        warning: 'text-amber-500',
        critical: 'text-red-500 animate-pulse'
    };

    return (
        <span className={`text-xs font-medium flex items-center gap-1 ${colors[urgency]}`}>
            <Icon name="timer" className="text-xs" />
            {elapsed}
        </span>
    );
};

export const OrderDashboard: React.FC = () => {
    const [sessions, setSessions] = useState<any[]>([]);
    const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
    const [orders, setOrders] = useState<Order[]>([]);
    const [stats, setStats] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
    const [filterPeriod, setFilterPeriod] = useState<'today' | 'week' | 'all'>('today');

    useSocket({
        events: {
            newOrder: ({ sessionId, order }: any) => {
                if (activeSessionId === sessionId) {
                    setOrders(prev => [order, ...prev]);
                    playNotificationSound();
                }
            },
            orderUpdated: ({ sessionId, order }: any) => {
                if (activeSessionId === sessionId) {
                    setOrders(prev => prev.map(o => o.id === order.id ? order : o));
                }
            }
        },
        enabled: !!activeSessionId
    });

    useEffect(() => {
        fetchSessions();
    }, []);

    useEffect(() => {
        if (activeSessionId) {
            fetchOrders();
            fetchStats();
        }
    }, [activeSessionId]);

    const fetchSessions = async () => {
        try {
            const res = await authFetch(getApiUrl('/api/sessions'));
            const data = await res.json();
            setSessions(data);
            if (data.length > 0 && !activeSessionId) setActiveSessionId(data[0].id);
        } catch (err) {
            console.error('Failed to fetch sessions', err);
        }
    };

    const fetchOrders = async () => {
        setLoading(true);
        try {
            const res = await authFetch(getApiUrl(`/api/${activeSessionId}/catalog/orders?limit=50`));
            const data = await res.json();
            setOrders(Array.isArray(data) ? data : []);
        } catch (err) {
            console.error('Failed to fetch orders', err);
            setOrders([]);
        } finally {
            setLoading(false);
        }
    };

    const fetchStats = async () => {
        try {
            const res = await authFetch(getApiUrl(`/api/${activeSessionId}/catalog/orders/stats`));
            setStats(await res.json());
        } catch (err) {
            console.error('Failed to fetch stats', err);
        }
    };

    const handleStatusUpdate = async (orderId: string, status: string) => {
        try {
            await authFetch(getApiUrl(`/api/${activeSessionId}/catalog/orders/${orderId}/status`), {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ status })
            });
        } catch (err) {
            console.error('Failed to update order status', err);
        }
    };

    const playNotificationSound = () => {
        const audio = new Audio('/notification.mp3');
        audio.play().catch(() => { });
    };

    // Filter orders by period
    const filteredByPeriod = orders.filter(order => {
        if (filterPeriod === 'all') return true;
        const orderDate = new Date(order.created_at);
        const now = new Date();
        if (filterPeriod === 'today') {
            return orderDate.toDateString() === now.toDateString();
        }
        // week
        const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        return orderDate >= weekAgo;
    });

    if (!activeSessionId) {
        return (
            <div className="flex items-center justify-center h-full">
                <div className="text-center">
                    <div className="w-16 h-16 mx-auto mb-4 rounded-2xl bg-gray-100 dark:bg-gray-800 flex items-center justify-center">
                        <Icon name="receipt_long" className="text-3xl text-gray-400" />
                    </div>
                    <p className="text-gray-500 font-medium">Carregando sessões...</p>
                </div>
            </div>
        );
    }

    const columns = [
        { status: ['pending', 'confirmed'], title: 'Novos Pedidos', icon: 'notifications_active', color: '#f59e0b', transitions: ['preparing', 'cancelled'] },
        { status: ['preparing'], title: 'Em Preparo', icon: 'soup_kitchen', color: '#8b5cf6', transitions: ['delivering', 'cancelled'] },
        { status: ['delivering'], title: 'Em Entrega', icon: 'delivery_dining', color: '#06b6d4', transitions: ['delivered', 'cancelled'] },
        { status: ['delivered'], title: 'Concluídos', icon: 'check_circle', color: '#10b981', transitions: [] },
        { status: ['cancelled'], title: 'Cancelados', icon: 'cancel', color: '#ef4444', transitions: [] }
    ];

    return (
        <div className="flex h-full flex-col bg-[#f8fafc] dark:bg-[#0b1120] -m-4 sm:-m-6">
            {/* HEADER */}
            <div className="px-6 md:px-8 py-5 bg-white/80 dark:bg-[#1e293b]/80 backdrop-blur-md border-b border-gray-200 dark:border-gray-800 sticky top-0 z-10">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div className="flex items-center gap-4">
                        <div className="bg-gradient-to-br from-orange-500 to-red-500 p-3 rounded-2xl text-white shadow-lg shadow-orange-500/20">
                            <Icon name="receipt_long" size={28} />
                        </div>
                        <div>
                            <h1 className="text-2xl font-bold text-gray-800 dark:text-white tracking-tight">
                                Central de Pedidos
                            </h1>
                            <p className="text-sm text-gray-500 font-medium">
                                Acompanhe e gerencie pedidos em tempo real
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-3">
                        {/* Period Filter */}
                        <div className="flex bg-gray-100 dark:bg-gray-800 rounded-xl p-1 shadow-inner">
                            {[
                                { id: 'today' as const, label: 'Hoje' },
                                { id: 'week' as const, label: 'Semana' },
                                { id: 'all' as const, label: 'Todos' }
                            ].map(period => (
                                <button
                                    key={period.id}
                                    onClick={() => setFilterPeriod(period.id)}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all duration-200 ${filterPeriod === period.id
                                        ? 'bg-white dark:bg-gray-700 text-gray-900 dark:text-white shadow-sm'
                                        : 'text-gray-500 hover:text-gray-700 dark:hover:text-gray-300'
                                        }`}
                                >
                                    {period.label}
                                </button>
                            ))}
                        </div>

                        {/* Session Selector */}
                        <div className="relative">
                            <select
                                value={activeSessionId}
                                onChange={e => setActiveSessionId(e.target.value)}
                                className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl px-4 py-2.5 text-sm font-medium focus:ring-2 focus:ring-orange-500 outline-none appearance-none pr-10 cursor-pointer shadow-sm hover:border-orange-300 transition-colors"
                            >
                                {sessions.map(s => <option key={s.id} value={s.id}>{s.name || s.id}</option>)}
                            </select>
                            <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-gray-400">
                                <Icon name="expand_more" size={18} />
                            </div>
                        </div>

                        {/* Refresh */}
                        <button
                            onClick={() => { fetchOrders(); fetchStats(); }}
                            className="p-2.5 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-700 transition shadow-sm text-gray-600 dark:text-gray-300"
                            title="Atualizar"
                        >
                            <Icon name="refresh" size={20} />
                        </button>
                    </div>
                </div>
            </div>

            {/* STATS BAR */}
            {stats && (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4 px-6 md:px-8 py-4">
                    <StatCard
                        icon="shopping_bag"
                        label="Pedidos Hoje"
                        value={stats.today?.orders ?? 0}
                        gradient="from-emerald-500 to-teal-500"
                        shadowColor="shadow-emerald-500/10"
                    />
                    <StatCard
                        icon="payments"
                        label="Faturamento"
                        value={`R$ ${(stats.today?.revenue ?? 0).toFixed(2)}`}
                        gradient="from-blue-500 to-indigo-500"
                        shadowColor="shadow-blue-500/10"
                    />
                    <StatCard
                        icon="pending_actions"
                        label="Pendentes"
                        value={stats.pending ?? 0}
                        gradient="from-amber-500 to-orange-500"
                        shadowColor="shadow-amber-500/10"
                    />
                    <StatCard
                        icon="trending_up"
                        label="Ticket Médio"
                        value={`R$ ${(stats.averageTicket ?? 0).toFixed(2)}`}
                        gradient="from-violet-500 to-purple-500"
                        shadowColor="shadow-violet-500/10"
                    />
                </div>
            )}

            {/* KANBAN BOARD */}
            <div className="flex-1 overflow-x-auto px-6 md:px-8 pb-6">
                {loading ? (
                    <div className="flex items-center justify-center h-64">
                        <div className="animate-spin w-10 h-10 border-4 border-orange-500 border-t-transparent rounded-full" />
                    </div>
                ) : (
                    <div className="flex gap-4 min-w-max pb-4">
                        {columns.map(col => {
                            const colOrders = filteredByPeriod.filter(o => col.status.includes(o.status));
                            return (
                                <KanbanColumn
                                    key={col.title}
                                    title={col.title}
                                    icon={col.icon}
                                    color={col.color}
                                    orders={colOrders}
                                    onStatusUpdate={handleStatusUpdate}
                                    transitions={col.transitions}
                                    expandedOrderId={expandedOrderId}
                                    onToggleExpand={(id: string) => setExpandedOrderId(prev => prev === id ? null : id)}
                                />
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
};

// ─── Stat Card ──────────────────────────────────────────────────────────────────

const StatCard: React.FC<{ icon: string; label: string; value: string | number; gradient: string; shadowColor: string }> = ({
    icon, label, value, gradient, shadowColor
}) => (
    <div className={`bg-white dark:bg-[#1e293b] p-4 rounded-2xl border border-gray-100 dark:border-gray-800 shadow-sm ${shadowColor} hover:shadow-md transition-shadow duration-200`}>
        <div className="flex items-center gap-3">
            <div className={`w-11 h-11 rounded-xl bg-gradient-to-br ${gradient} flex items-center justify-center text-white shadow-lg`}>
                <Icon name={icon} size={22} />
            </div>
            <div className="min-w-0">
                <p className="text-[11px] text-gray-400 font-semibold uppercase tracking-wider">{label}</p>
                <p className="text-xl font-bold text-gray-800 dark:text-white truncate">{value}</p>
            </div>
        </div>
    </div>
);

// ─── Kanban Column ──────────────────────────────────────────────────────────────

const KanbanColumn: React.FC<{
    title: string;
    icon: string;
    color: string;
    orders: Order[];
    onStatusUpdate: (id: string, status: string) => void;
    transitions: string[];
    expandedOrderId: string | null;
    onToggleExpand: (id: string) => void;
}> = ({ title, icon, color, orders, onStatusUpdate, transitions, expandedOrderId, onToggleExpand }) => (
    <div className="w-[300px] flex flex-col gap-3 min-h-[200px]">
        {/* Column Header */}
        <div
            className="flex items-center justify-between p-3 rounded-2xl border"
            style={{
                backgroundColor: color + '10',
                borderColor: color + '25'
            }}
        >
            <div className="flex items-center gap-2">
                <Icon name={icon} style={{ color }} className="text-lg" />
                <span className="font-bold text-sm text-gray-800 dark:text-white">{title}</span>
            </div>
            <div
                className="min-w-[24px] h-6 rounded-full flex items-center justify-center text-xs font-bold text-white px-2"
                style={{ backgroundColor: color }}
            >
                {orders.length}
            </div>
        </div>

        {/* Cards */}
        <div className="flex flex-col gap-3 flex-1">
            {orders.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 opacity-40">
                    <Icon name="inbox" className="text-3xl text-gray-400 mb-2" />
                    <p className="text-xs text-gray-400 font-medium">Nenhum pedido</p>
                </div>
            ) : (
                orders.map(order => (
                    <OrderCard
                        key={order.id}
                        order={order}
                        onStatusUpdate={onStatusUpdate}
                        transitions={transitions}
                        isExpanded={expandedOrderId === order.id}
                        onToggleExpand={() => onToggleExpand(order.id)}
                    />
                ))
            )}
        </div>
    </div>
);

// ─── Order Card ─────────────────────────────────────────────────────────────────

const OrderCard: React.FC<{
    order: Order;
    onStatusUpdate: (id: string, status: string) => void;
    transitions: string[];
    isExpanded: boolean;
    onToggleExpand: () => void;
}> = ({ order, onStatusUpdate, transitions, isExpanded, onToggleExpand }) => {
    const statusConfig = STATUS_CONFIG[order.status] || STATUS_CONFIG.pending;
    const paymentInfo = PAYMENT_ICONS[order.payment_method || 'default'] || PAYMENT_ICONS.default;

    const TRANSITION_LABELS: Record<string, { label: string; icon: string; color: string }> = {
        preparing: { label: 'Preparar', icon: 'soup_kitchen', color: '#8b5cf6' },
        delivering: { label: 'Enviar', icon: 'delivery_dining', color: '#06b6d4' },
        delivered: { label: 'Concluir', icon: 'check_circle', color: '#10b981' },
        cancelled: { label: 'Cancelar', icon: 'close', color: '#ef4444' }
    };

    return (
        <div
            className="bg-white dark:bg-[#1e293b] rounded-2xl border border-gray-100 dark:border-gray-800 shadow-sm hover:shadow-lg transition-all duration-300 cursor-pointer overflow-hidden group"
            onClick={onToggleExpand}
        >
            {/* Top accent bar */}
            <div className="h-1 w-full" style={{ background: `linear-gradient(90deg, ${statusConfig.color}, ${statusConfig.color}80)` }} />

            <div className="p-4">
                {/* Header: Name + Time */}
                <div className="flex items-start justify-between mb-3">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                        <div
                            className="w-9 h-9 rounded-xl flex items-center justify-center text-white text-sm font-bold shrink-0"
                            style={{ background: `linear-gradient(135deg, ${statusConfig.color}, ${statusConfig.color}cc)` }}
                        >
                            {(order.lead_name || '?')[0].toUpperCase()}
                        </div>
                        <div className="min-w-0">
                            <h4 className="font-bold text-sm text-gray-800 dark:text-white truncate">
                                {order.lead_name || 'Cliente'}
                            </h4>
                            <div className="flex items-center gap-2">
                                <span className="text-[10px] text-gray-400 font-mono">
                                    #{order.id.slice(-6)}
                                </span>
                                <span className="text-[10px] px-1.5 py-0.5 rounded-md font-semibold" style={{ backgroundColor: statusConfig.color + '15', color: statusConfig.color }}>
                                    {statusConfig.label}
                                </span>
                            </div>
                        </div>
                    </div>
                    <WaitTimer createdAt={order.created_at} />
                </div>

                {/* Items Preview */}
                <div className="space-y-1.5 mb-3">
                    {order.items.slice(0, isExpanded ? undefined : 2).map((item, idx) => (
                        <div key={idx} className="flex items-center justify-between text-xs">
                            <span className="text-gray-600 dark:text-gray-300 truncate flex-1 mr-2">
                                <span className="font-semibold text-gray-800 dark:text-gray-100">{item.quantity}x</span>{' '}
                                {item.product_name}
                                {item.variation_name && (
                                    <span className="text-gray-400"> ({item.variation_name})</span>
                                )}
                            </span>
                            <span className="font-medium text-gray-500 dark:text-gray-400 shrink-0">
                                R$ {(item.quantity * item.unit_price).toFixed(2)}
                            </span>
                        </div>
                    ))}
                    {!isExpanded && order.items.length > 2 && (
                        <p className="text-[10px] text-gray-400 font-medium">
                            +{order.items.length - 2} ite{order.items.length - 2 === 1 ? 'm' : 'ns'}
                        </p>
                    )}
                </div>

                {/* Expanded Details */}
                {isExpanded && (
                    <div className="space-y-2 mb-3 pt-2 border-t border-gray-100 dark:border-gray-700 animate-fade-in">
                        {order.delivery_fee > 0 && (
                            <div className="flex justify-between text-xs">
                                <span className="text-gray-400">Taxa de Entrega</span>
                                <span className="font-medium text-gray-500">R$ {order.delivery_fee.toFixed(2)}</span>
                            </div>
                        )}
                        <div className="flex justify-between text-xs">
                            <span className="text-gray-400">Horário</span>
                            <span className="font-medium text-gray-500">
                                {new Date(order.created_at).toLocaleString('pt-BR', {
                                    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
                                })}
                            </span>
                        </div>
                        {order.delivery_address && (
                            <div className="flex items-start gap-1.5 text-xs bg-gray-50 dark:bg-gray-800/50 p-2 rounded-xl mt-1">
                                <Icon name="location_on" className="text-orange-400 text-sm mt-0.5 shrink-0" />
                                <span className="text-gray-500 dark:text-gray-400 leading-relaxed">{order.delivery_address}</span>
                            </div>
                        )}
                    </div>
                )}

                {/* Footer: Total + Payment + Actions */}
                <div className="flex items-center justify-between pt-3 border-t border-gray-100 dark:border-gray-700">
                    <div className="flex items-center gap-2">
                        <span className="text-base font-bold text-emerald-600">
                            R$ {order.total.toFixed(2)}
                        </span>
                        <div className="flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-gray-100 dark:bg-gray-700">
                            <Icon name={paymentInfo.icon} className="text-xs text-gray-400" />
                            <span className="text-[10px] font-medium text-gray-500">{paymentInfo.label}</span>
                        </div>
                    </div>

                    {transitions.length > 0 && (
                        <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                            {transitions.map(status => {
                                const tConfig = TRANSITION_LABELS[status];
                                if (!tConfig) return null;
                                const isCancelAction = status === 'cancelled';
                                return (
                                    <button
                                        key={status}
                                        onClick={() => onStatusUpdate(order.id, status)}
                                        className={`flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold transition-all duration-150 active:scale-95 ${isCancelAction
                                            ? 'bg-red-50 dark:bg-red-900/20 text-red-500 hover:bg-red-100 dark:hover:bg-red-900/40'
                                            : 'text-white shadow-md hover:shadow-lg'
                                            }`}
                                        style={isCancelAction ? {} : { backgroundColor: tConfig.color }}
                                        title={tConfig.label}
                                    >
                                        <Icon name={tConfig.icon} className="text-sm" />
                                        <span className="hidden sm:inline">{tConfig.label}</span>
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
