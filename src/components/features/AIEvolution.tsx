import React, { useCallback, useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiDelete, apiFetch, apiPost, apiPut } from '../../services/api';
import { useToast } from '../../contexts/ToastContext';
import { timeAgo } from '../../utils/openChat';
import { Icon } from '../ui/Icon';
import { Loading } from '../ui/Loading';
import { cardClass, inputClass, primaryButton, SessionPage, softButton } from '../ui/SessionPage';

interface Gap {
    id: string;
    question: string;
    answer: string | null;
    status: 'open' | 'answered';
    hits: number;
    chat_id: string | null;
    customer: string | null;
    updated_at: number;
}
interface Evolution {
    overview: { conversations: number; handedOver: number; autonomy: number | null; openGaps: number; taught: number; events: Record<string, number> };
    usage: {
        monthCost: number;
        budget: number;
        byPurpose: { purpose: string; label: string; calls: number; tokensIn: number; tokensOut: number; cost: number; unpriced: number }[];
        byDay: { day: string; cost: number; calls: number }[];
    };
    gaps: Gap[];
}

const usd = (value: number) => `US$ ${value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: value > 0 && value < 0.1 ? 4 : 2 })}`;

const Stat: React.FC<{ label: string; value: string; hint: string }> = ({ label, value, hint }) => (
    <div className={`${cardClass} p-4`}>
        <p className="text-sm text-gray-500 dark:text-gray-400">{label}</p>
        <p className="text-2xl font-bold text-gray-900 dark:text-white mt-1">{value}</p>
        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{hint}</p>
    </div>
);

const GapItem: React.FC<{ gap: Gap; sessionId: string; onChange: () => void }> = ({ gap, sessionId, onChange }) => {
    const [editing, setEditing] = useState(gap.status === 'open');
    const [text, setText] = useState(gap.answer || '');
    const [send, setSend] = useState(gap.status === 'open' && !!gap.chat_id);
    const [busy, setBusy] = useState(false);
    const { showToast } = useToast();
    const path = `/api/sessions/${sessionId}/gaps/${gap.id}`;

    const run = async (action: () => Promise<any>, success: string) => {
        setBusy(true);
        try {
            const result = await action();
            if (result.warning) showToast(result.warning, 'error', 7000);
            else showToast(success, 'success');
            setEditing(false);
            onChange();
        } catch (error) {
            showToast((error as Error).message, 'error');
        } finally {
            setBusy(false);
        }
    };

    return (
        <li className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                    <p className="font-semibold text-gray-900 dark:text-white">{gap.question}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                        {gap.status === 'open' ? `Perguntada ${gap.hits === 1 ? 'uma vez' : `${gap.hits} vezes`}` : 'Ensinada'}
                        {gap.customer && `, por ${gap.customer}`} · {timeAgo(gap.updated_at)}
                    </p>
                </div>
                <div className="flex gap-1">
                    {!editing && (
                        <button onClick={() => setEditing(true)} aria-label={`Editar: ${gap.question}`} className="p-1.5 text-gray-500 hover:text-primary">
                            <Icon name="edit" size={18} />
                        </button>
                    )}
                    <button
                        disabled={busy}
                        onClick={() => run(() => apiDelete(path), gap.status === 'open' ? 'Pergunta ignorada.' : 'Resposta esquecida.')}
                        aria-label={`${gap.status === 'open' ? 'Ignorar' : 'Esquecer'}: ${gap.question}`}
                        className="p-1.5 text-gray-500 hover:text-red-600"
                    >
                        <Icon name={gap.status === 'open' ? 'close' : 'delete'} size={18} />
                    </button>
                </div>
            </div>
            {editing ? (
                <div className="mt-3 space-y-2">
                    <textarea aria-label={`Resposta para: ${gap.question}`} rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Escreva a resposta certa" className={inputClass} />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        {gap.chat_id ? (
                            <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200">
                                <input type="checkbox" checked={send} onChange={(e) => setSend(e.target.checked)} />
                                Enviar também para {gap.customer || 'o cliente'} no WhatsApp
                            </label>
                        ) : (
                            <span />
                        )}
                        <button disabled={busy || !text.trim()} onClick={() => run(() => apiPut(path, { answer: text, sendToCustomer: send }), 'A IA aprendeu esta resposta.')} className={primaryButton}>
                            Ensinar
                        </button>
                    </div>
                </div>
            ) : (
                <p className="mt-2 text-sm text-gray-600 dark:text-gray-300 whitespace-pre-wrap">{gap.answer}</p>
            )}
        </li>
    );
};

const EvolutionPanel: React.FC<{ sessionId: string }> = ({ sessionId }) => {
    const [data, setData] = useState<Evolution | null>(null);
    const [adding, setAdding] = useState(false);
    const [draft, setDraft] = useState({ question: '', answer: '' });
    const { showToast } = useToast();

    const load = useCallback(
        () => apiFetch<Evolution>(`/api/sessions/${sessionId}/evolution`).then(setData).catch((error) => showToast(error.message, 'error')),
        [sessionId, showToast]
    );
    useEffect(() => {
        load();
    }, [load]);

    if (!data) return <Loading />;
    const { overview, usage, gaps } = data;
    const open = gaps.filter((g) => g.status === 'open');
    const taught = gaps.filter((g) => g.status === 'answered');
    const { blocked = 0, robot = 0 } = overview.events;
    const unpriced = usage.byPurpose.reduce((sum, p) => sum + p.unpriced, 0);

    const teach = async () => {
        try {
            await apiPost(`/api/sessions/${sessionId}/gaps`, draft);
            setDraft({ question: '', answer: '' });
            setAdding(false);
            showToast('A IA aprendeu esta resposta.', 'success');
            load();
        } catch (error) {
            showToast((error as Error).message, 'error');
        }
    };

    return (
        <div className="space-y-5">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <Stat label="Resolvidas sem ajuda" value={overview.autonomy === null ? '–' : `${overview.autonomy}%`} hint={overview.conversations ? `Foram para uma pessoa: ${overview.handedOver} de ${overview.conversations}` : 'Sem conversas em 30 dias'} />
                <Stat label="Falta ensinar" value={String(overview.openGaps)} hint={overview.taught === 1 ? '1 resposta já ensinada' : `${overview.taught} respostas já ensinadas`} />
                <Stat label="Respostas corrigidas" value={String(blocked)} hint={robot ? `${robot} ${robot === 1 ? 'conversa' : 'conversas'} com robô interrompida${robot === 1 ? '' : 's'}` : 'Valores sem confirmação barrados'} />
                <Stat label="Gasto no mês" value={usd(usage.monthCost)} hint={usage.budget ? `Limite de ${usd(usage.budget)}` : 'Sem limite definido'} />
            </div>

            <section className={cardClass}>
                <div className="flex flex-wrap items-center justify-between gap-3 p-4 border-b border-gray-100 dark:border-gray-800">
                    <div>
                        <h2 className="font-bold text-gray-900 dark:text-white">O que a IA não soube responder</h2>
                        <p className="text-sm text-gray-500 dark:text-gray-400">Responda uma vez e ela usa nas próximas conversas.</p>
                    </div>
                    <button onClick={() => setAdding(!adding)} className={softButton}>
                        <Icon name="add" size={18} /> Ensinar algo novo
                    </button>
                </div>
                {adding && (
                    <div className="p-4 space-y-2 border-b border-gray-100 dark:border-gray-800">
                        <input aria-label="Pergunta" value={draft.question} onChange={(e) => setDraft({ ...draft, question: e.target.value })} placeholder="Pergunta. Ex.: Vocês entregam aos domingos?" className={inputClass} />
                        <textarea aria-label="Resposta" rows={2} value={draft.answer} onChange={(e) => setDraft({ ...draft, answer: e.target.value })} placeholder="Resposta certa" className={inputClass} />
                        <div className="flex justify-end">
                            <button disabled={!draft.question.trim() || !draft.answer.trim()} onClick={teach} className={primaryButton}>
                                Ensinar
                            </button>
                        </div>
                    </div>
                )}
                {open.length ? (
                    <ul className="divide-y divide-gray-100 dark:divide-gray-800">
                        {open.map((gap) => (
                            <GapItem key={gap.id} gap={gap} sessionId={sessionId} onChange={load} />
                        ))}
                    </ul>
                ) : (
                    <p className="p-6 text-center text-sm text-gray-500 dark:text-gray-400">Nenhuma dúvida pendente.</p>
                )}
            </section>

            {taught.length > 0 && (
                <section className={cardClass}>
                    <h2 className="p-4 font-bold text-gray-900 dark:text-white border-b border-gray-100 dark:border-gray-800">Respostas ensinadas</h2>
                    <ul className="divide-y divide-gray-100 dark:divide-gray-800">
                        {taught.map((gap) => (
                            <GapItem key={`${gap.id}-${gap.updated_at}`} gap={gap} sessionId={sessionId} onChange={load} />
                        ))}
                    </ul>
                </section>
            )}

            <section className={`${cardClass} p-4`}>
                <h2 className="font-bold text-gray-900 dark:text-white">Quanto a IA custou em 30 dias</h2>
                {usage.byPurpose.length ? (
                    <div className="grid lg:grid-cols-2 gap-6 mt-3">
                        <div className="h-52" role="img" aria-label="Gráfico do custo diário da IA em dólares">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={usage.byDay.map((d) => ({ ...d, label: `${d.day.slice(8)}/${d.day.slice(5, 7)}` }))}>
                                    <CartesianGrid vertical={false} stroke="#94a3b8" strokeOpacity={0.25} />
                                    <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={12} stroke="#94a3b8" />
                                    <YAxis width={48} tickLine={false} axisLine={false} fontSize={12} stroke="#94a3b8" />
                                    <Tooltip formatter={(value) => [usd(Number(value)), 'Custo']} cursor={{ fill: '#94a3b8', fillOpacity: 0.12 }} contentStyle={{ borderRadius: 12, color: '#0f172a' }} />
                                    <Bar dataKey="cost" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={28} />
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                        <table className="w-full text-sm self-start text-gray-700 dark:text-gray-200">
                            <thead className="text-left text-gray-500 dark:text-gray-400">
                                <tr>
                                    <th className="py-1 font-medium">Uso</th>
                                    <th className="py-1 font-medium text-right">Chamadas</th>
                                    <th className="py-1 font-medium text-right">Custo</th>
                                </tr>
                            </thead>
                            <tbody className="tabular-nums">
                                {usage.byPurpose.map((p) => (
                                    <tr key={p.purpose} className="border-t border-gray-100 dark:border-gray-800">
                                        <td className="py-2">{p.label}</td>
                                        <td className="py-2 text-right">{p.calls}</td>
                                        <td className="py-2 text-right">{usd(p.cost)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                ) : (
                    <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">O custo aparece aqui depois da primeira resposta da IA.</p>
                )}
                {unpriced > 0 && <p className="mt-3 text-xs text-amber-700 dark:text-amber-300">{unpriced} chamadas vieram sem preço da OpenRouter: o gasto real é maior que o mostrado.</p>}
            </section>
        </div>
    );
};

export const AIEvolution: React.FC = () => (
    <SessionPage icon="school" title="Evolução da IA" description="Onde ela resolve sozinha, onde erra, o que falta ensinar e quanto custa.">
        {(sessionId) => <EvolutionPanel sessionId={sessionId} />}
    </SessionPage>
);
