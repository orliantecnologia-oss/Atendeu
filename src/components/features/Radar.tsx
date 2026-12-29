import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, apiPost } from '../../services/api';
import { useToast } from '../../contexts/ToastContext';
import { openChat, timeAgo } from '../../utils/openChat';
import { Icon } from '../ui/Icon';
import { Loading } from '../ui/Loading';
import { cardClass, EmptyState, primaryButton, SessionPage, softButton } from '../ui/SessionPage';

type ReasonType = 'waiting' | 'angry' | 'gap' | 'task' | 'cooling';

interface RadarItem {
    chat_id: string;
    name: string;
    summary: string;
    last_message: string;
    last_message_from: string;
    last_at: number;
    waitingSince: number | null;
    reasons: { type: ReasonType; score: number; text: string }[];
}

const STYLES: Record<ReasonType, { icon: string; label: string; badge: string }> = {
    waiting: { icon: 'hourglass_top', label: 'Esperando resposta', badge: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200' },
    angry: { icon: 'mood_bad', label: 'Insatisfeitos', badge: 'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200' },
    gap: { icon: 'help', label: 'Falta confirmar', badge: 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200' },
    task: { icon: 'alarm', label: 'Lembretes vencidos', badge: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200' },
    cooling: { icon: 'ac_unit', label: 'Esfriando', badge: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200' }
};

const RadarList: React.FC<{ sessionId: string }> = ({ sessionId }) => {
    const [items, setItems] = useState<RadarItem[] | null>(null);
    const [filter, setFilter] = useState<ReasonType | null>(null);
    const { showToast } = useToast();
    const base = `/api/sessions/${sessionId}/radar`;

    const load = useCallback(
        () => apiFetch<RadarItem[]>(base).then(setItems).catch((error) => showToast(error.message, 'error')),
        [base, showToast]
    );
    useEffect(() => {
        load();
        const interval = setInterval(load, 30000);
        return () => clearInterval(interval);
    }, [load]);

    const dismiss = async (item: RadarItem) => {
        try {
            await apiPost(`${base}/${encodeURIComponent(item.chat_id)}/dismiss`, {});
            setItems((prev) => prev && prev.filter((i) => i.chat_id !== item.chat_id));
        } catch (error) {
            showToast((error as Error).message, 'error');
        }
    };

    if (!items) return <Loading />;
    if (!items.length) {
        return <EmptyState icon="check_circle" title="Tudo em dia" text="Ninguém esperando resposta e nenhum negócio quente parado. O radar atualiza sozinho." />;
    }

    const has = (item: RadarItem, type: ReasonType) => item.reasons.some((r) => r.type === type);
    const types = (Object.keys(STYLES) as ReasonType[]).filter((type) => items.some((i) => has(i, type)));
    const active = filter && types.includes(filter) ? filter : null;
    const visible = active ? items.filter((i) => has(i, active)) : items;

    return (
        <>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar por motivo">
                {types.map((type) => (
                    <button
                        key={type}
                        aria-pressed={active === type}
                        onClick={() => setFilter(active === type ? null : type)}
                        className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold ${STYLES[type].badge} ${active === type ? 'ring-2 ring-primary' : ''} ${active && active !== type ? 'opacity-50' : ''}`}
                    >
                        <Icon name={STYLES[type].icon} size={16} />
                        {STYLES[type].label}
                        <span className="tabular-nums">{items.filter((i) => has(i, type)).length}</span>
                    </button>
                ))}
            </div>
            <ul className={`${cardClass} divide-y divide-gray-100 dark:divide-gray-800`}>
                {visible.map((item) => (
                    <li key={item.chat_id} className="flex flex-wrap items-center gap-3 p-4">
                        <div className="flex-1 min-w-[220px]">
                            <div className="flex flex-wrap items-center gap-2">
                                <strong className="text-gray-900 dark:text-white">{item.name || item.chat_id.split('@')[0]}</strong>
                                {item.reasons.map((r) => (
                                    <span key={r.type} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${STYLES[r.type].badge}`}>
                                        <Icon name={STYLES[r.type].icon} size={13} />
                                        {r.text}
                                    </span>
                                ))}
                            </div>
                            <p className="mt-1 text-sm text-gray-600 dark:text-gray-300 line-clamp-2">
                                <span className="font-semibold">{item.last_message_from === 'user' ? 'Cliente: ' : 'Você: '}</span>
                                {item.last_message}
                            </p>
                            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                                {item.waitingSince ? `Esperando há ${timeAgo(item.waitingSince)}` : `Última mensagem há ${timeAgo(item.last_at)}`}
                            </p>
                        </div>
                        <div className="flex gap-2">
                            <button onClick={() => dismiss(item)} className={softButton} title="Sai do radar até o cliente escrever de novo">
                                Dispensar
                            </button>
                            <button onClick={() => openChat(sessionId, item.chat_id)} className={primaryButton}>
                                <Icon name="forum" size={18} /> Abrir
                            </button>
                        </div>
                    </li>
                ))}
            </ul>
        </>
    );
};

export const Radar: React.FC = () => (
    <SessionPage icon="radar" title="Radar" description="Conversas que podem se perder se ninguém agir, da mais urgente para a menos.">
        {(sessionId) => <RadarList sessionId={sessionId} />}
    </SessionPage>
);
