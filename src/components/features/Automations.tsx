import React, { useCallback, useEffect, useState } from 'react';
import { apiDelete, apiFetch, apiPost, apiPut } from '../../services/api';
import { useToast } from '../../contexts/ToastContext';
import { timeAgo } from '../../utils/openChat';
import { ConfirmModal } from '../ui/ConfirmModal';
import { Icon } from '../ui/Icon';
import { Loading } from '../ui/Loading';
import { cardClass, EmptyState, inputClass, primaryButton, SessionPage, softButton, Toggle } from '../ui/SessionPage';

interface Condition {
    field: string;
    op: string;
    value: string;
}
interface Action {
    type: string;
    value: string;
}
interface Automation {
    id?: string;
    name: string;
    trigger_type: string;
    trigger_value: string;
    conditions: Condition[];
    actions: Action[];
    cooldown_hours: number;
    is_active?: number;
    runs?: number;
    last_run?: number | null;
}
interface Option {
    id: string;
    title?: string;
    name?: string;
}
interface Run {
    id: string;
    automation: string;
    customer: string | null;
    chat_id: string;
    status: string;
    created_at: number;
    results: { type: string; status: string; detail?: string }[];
}
interface Data {
    items: Automation[];
    runs: Run[];
    columns: Option[];
    sequences: Option[];
}

const TRIGGERS: Record<string, { label: string; icon: string; filter?: string }> = {
    message: { label: 'Chegar uma mensagem', icon: 'chat', filter: 'Só se contiver (separe por vírgula)' },
    new_lead: { label: 'Entrar um contato novo', icon: 'person_add' },
    tag_added: { label: 'Receber uma etiqueta', icon: 'label', filter: 'Qual etiqueta (vazio: qualquer uma)' },
    stage_changed: { label: 'Mudar de coluna no funil', icon: 'view_kanban', filter: 'column' },
    order_confirmed: { label: 'Confirmar um pedido', icon: 'shopping_bag' },
    appointment_created: { label: 'Marcar um horário', icon: 'event' },
    human_requested: { label: 'Pedir uma pessoa', icon: 'support_agent' }
};
const FIELDS: Record<string, { label: string; ops: string[]; options?: Record<string, string> }> = {
    temperature: { label: 'Temperatura', ops: ['eq', 'neq'], options: { hot: 'Quente', warm: 'Morno', cold: 'Frio' } },
    sentiment: { label: 'Sentimento', ops: ['eq', 'neq'], options: { happy: 'Feliz', interested: 'Interessado', neutral: 'Neutro', angry: 'Irritado' } },
    stage: { label: 'Coluna do funil', ops: ['eq', 'neq'] },
    tags: { label: 'Etiquetas', ops: ['contains', 'not_contains'] },
    message: { label: 'Mensagem', ops: ['contains', 'not_contains'] },
    total: { label: 'Total do pedido', ops: ['gte', 'lte'] }
};
const OPS: Record<string, string> = { eq: 'é', neq: 'não é', contains: 'contém', not_contains: 'não contém', gte: 'a partir de', lte: 'até' };
const ACTIONS: Record<string, { label: string; placeholder?: string; long?: boolean }> = {
    send_message: { label: 'Enviar mensagem', placeholder: 'Oi {nome}! ...', long: true },
    add_tag: { label: 'Pôr etiqueta', placeholder: 'Nome da etiqueta' },
    remove_tag: { label: 'Tirar etiqueta', placeholder: 'Nome da etiqueta' },
    move_lead: { label: 'Mover no funil' },
    enroll: { label: 'Iniciar follow-up' },
    create_task: { label: 'Criar lembrete para amanhã', placeholder: 'Ligar para {nome}' },
    notify: { label: 'Avisar a equipe', placeholder: '{nome} precisa de atenção' },
    pause_bot: { label: 'Pausar o robô e chamar uma pessoa' },
    webhook: { label: 'Avisar outro sistema (webhook)', placeholder: 'https://...' }
};

const TEMPLATES: Automation[] = [
    {
        name: 'Cliente irritado vai para uma pessoa',
        trigger_type: 'message', trigger_value: '', cooldown_hours: 12,
        conditions: [{ field: 'sentiment', op: 'eq', value: 'angry' }],
        actions: [{ type: 'pause_bot', value: '' }, { type: 'add_tag', value: 'atenção' }]
    },
    {
        name: 'Agradecer pedido grande',
        trigger_type: 'order_confirmed', trigger_value: '', cooldown_hours: 0,
        conditions: [{ field: 'total', op: 'gte', value: '200' }],
        actions: [{ type: 'add_tag', value: 'vip' }, { type: 'send_message', value: '{nome}, obrigado pelo pedido de {total}! Qualquer coisa, é só chamar por aqui.' }]
    },
    {
        name: 'Pediu orçamento: lembrar de retornar',
        trigger_type: 'message', trigger_value: 'orçamento, preço, quanto custa', cooldown_hours: 72,
        conditions: [],
        actions: [{ type: 'add_tag', value: 'orçamento' }, { type: 'create_task', value: 'Retornar o orçamento de {nome}' }]
    }
];
const BLANK: Automation = { name: '', trigger_type: 'message', trigger_value: '', conditions: [], actions: [{ type: 'send_message', value: '' }], cooldown_hours: 24 };

const STATUS: Record<string, { label: string; color: string }> = {
    ok: { label: 'Feita', color: 'text-emerald-700 dark:text-emerald-300' },
    skipped: { label: 'Não enviada', color: 'text-amber-700 dark:text-amber-300' },
    failed: { label: 'Com erro', color: 'text-red-700 dark:text-red-300' },
    running: { label: 'Interrompida', color: 'text-gray-500' }
};

const Choice: React.FC<{ label: string; value: string; options: [string, string][]; onChange: (v: string) => void; empty?: string }> = ({ label, value, options, onChange, empty }) => (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
        {empty && <option value="">{empty}</option>}
        {options.map(([id, text]) => (
            <option key={id} value={id}>
                {text}
            </option>
        ))}
    </select>
);

const Editor: React.FC<{ initial: Automation; data: Data; onSave: (a: Automation) => Promise<void>; onCancel: () => void }> = ({ initial, data, onSave, onCancel }) => {
    const [form, setForm] = useState(initial);
    const [saving, setSaving] = useState(false);
    const set = (changes: Partial<Automation>) => setForm((prev) => ({ ...prev, ...changes }));
    const columns = data.columns.map((c): [string, string] => [c.id, c.title || c.id]);
    const sequences = data.sequences.map((s): [string, string] => [s.id, s.name || s.id]);
    const trigger = TRIGGERS[form.trigger_type];
    const setCondition = (i: number, c: Condition) => set({ conditions: form.conditions.map((x, j) => (j === i ? c : x)) });
    const setAction = (i: number, a: Action) => set({ actions: form.actions.map((x, j) => (j === i ? a : x)) });
    const step = 'text-xs font-bold uppercase tracking-wider text-primary';

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSaving(true);
        await onSave(form);
        setSaving(false);
    };

    return (
        <form onSubmit={submit} className={`${cardClass} p-5 space-y-5`}>
            <label className="block text-sm font-semibold text-gray-800 dark:text-gray-100">
                Nome
                <input autoFocus required value={form.name} onChange={(e) => set({ name: e.target.value })} className={`${inputClass} mt-1 font-normal`} placeholder="Ex.: Avisar quando pedirem orçamento" />
            </label>

            <fieldset className="space-y-2">
                <legend className={step}>Quando</legend>
                <div className="grid sm:grid-cols-2 gap-2">
                    <Choice label="Quando" value={form.trigger_type} options={Object.entries(TRIGGERS).map(([id, t]) => [id, t.label])} onChange={(trigger_type) => set({ trigger_type, trigger_value: '' })} />
                    {trigger.filter === 'column' ? (
                        <Choice label="Para qual coluna" value={form.trigger_value} options={columns} onChange={(trigger_value) => set({ trigger_value })} empty="Qualquer coluna" />
                    ) : (
                        trigger.filter && <input aria-label={trigger.filter} placeholder={trigger.filter} value={form.trigger_value} onChange={(e) => set({ trigger_value: e.target.value })} className={inputClass} />
                    )}
                </div>
            </fieldset>

            <fieldset className="space-y-2">
                <legend className={step}>Se (opcional)</legend>
                {form.conditions.map((c, i) => {
                    const field = FIELDS[c.field] || FIELDS.message;
                    const options = c.field === 'stage' ? columns : field.options && Object.entries(field.options);
                    return (
                        <div key={i} className="grid grid-cols-[1fr_1fr_auto] sm:grid-cols-[1fr_1fr_2fr_auto] gap-2">
                            <Choice label="Campo" value={c.field} options={Object.entries(FIELDS).map(([id, f]) => [id, f.label])} onChange={(id) => setCondition(i, { field: id, op: FIELDS[id].ops[0], value: '' })} />
                            <Choice label="Comparação" value={c.op} options={field.ops.map((op) => [op, OPS[op]])} onChange={(op) => setCondition(i, { ...c, op })} />
                            <div className="col-span-2 sm:col-span-1 row-start-2 sm:row-start-auto">
                                {options ? (
                                    <Choice label="Valor" value={c.value} options={options} onChange={(value) => setCondition(i, { ...c, value })} empty="Escolha" />
                                ) : (
                                    <input aria-label="Valor" value={c.value} onChange={(e) => setCondition(i, { ...c, value: e.target.value })} className={inputClass} />
                                )}
                            </div>
                            <button type="button" aria-label="Remover condição" onClick={() => set({ conditions: form.conditions.filter((_, j) => j !== i) })} className="p-2 text-gray-500 hover:text-red-600">
                                <Icon name="close" size={18} />
                            </button>
                        </div>
                    );
                })}
                <button type="button" onClick={() => set({ conditions: [...form.conditions, { field: 'temperature', op: 'eq', value: 'hot' }] })} className={softButton}>
                    <Icon name="add" size={16} /> Condição
                </button>
            </fieldset>

            <fieldset className="space-y-2">
                <legend className={step}>Então</legend>
                {form.actions.map((a, i) => (
                    <div key={i} className="grid grid-cols-[1fr_auto] sm:grid-cols-[1fr_2fr_auto] gap-2 items-start">
                        <Choice label="Ação" value={a.type} options={Object.entries(ACTIONS).map(([id, x]) => [id, x.label])} onChange={(type) => setAction(i, { type, value: '' })} />
                        <div className="col-span-2 sm:col-span-1 row-start-2 sm:row-start-auto">
                            {a.type === 'move_lead' && <Choice label="Coluna" value={a.value} options={columns} onChange={(value) => setAction(i, { ...a, value })} empty="Escolha a coluna" />}
                            {a.type === 'enroll' && <Choice label="Sequência" value={a.value} options={sequences} onChange={(value) => setAction(i, { ...a, value })} empty={sequences.length ? 'Escolha a sequência' : 'Crie uma sequência em Follow-up'} />}
                            {ACTIONS[a.type].long && <textarea aria-label={ACTIONS[a.type].label} rows={2} value={a.value} placeholder={ACTIONS[a.type].placeholder} onChange={(e) => setAction(i, { ...a, value: e.target.value })} className={inputClass} />}
                            {ACTIONS[a.type].placeholder && !ACTIONS[a.type].long && <input aria-label={ACTIONS[a.type].label} value={a.value} placeholder={ACTIONS[a.type].placeholder} onChange={(e) => setAction(i, { ...a, value: e.target.value })} className={inputClass} />}
                        </div>
                        <button type="button" aria-label="Remover ação" onClick={() => set({ actions: form.actions.filter((_, j) => j !== i) })} className="p-2 text-gray-500 hover:text-red-600">
                            <Icon name="close" size={18} />
                        </button>
                    </div>
                ))}
                <button type="button" onClick={() => set({ actions: [...form.actions, { type: 'add_tag', value: '' }] })} className={softButton}>
                    <Icon name="add" size={16} /> Ação
                </button>
                <p className="text-xs text-gray-500 dark:text-gray-400">{'Nos textos, use {nome}, {telefone} e {total}.'}</p>
            </fieldset>

            <label className="flex flex-wrap items-center gap-2 text-sm text-gray-700 dark:text-gray-200">
                Com o mesmo contato, esperar
                <input type="number" min={0} max={720} value={form.cooldown_hours} onChange={(e) => set({ cooldown_hours: Number(e.target.value) })} className={`${inputClass} !w-20`} />
                horas antes de repetir (0 repete sempre)
            </label>

            <div className="flex justify-end gap-2">
                <button type="button" onClick={onCancel} className={softButton}>
                    Cancelar
                </button>
                <button disabled={saving || !form.actions.length} className={primaryButton}>
                    Salvar
                </button>
            </div>
        </form>
    );
};

const describe = (a: Automation, data: Data) => {
    const column = (id: string) => data.columns.find((c) => c.id === id)?.title || id;
    const trigger = TRIGGERS[a.trigger_type]?.label || a.trigger_type;
    const filter = a.trigger_value ? ` (${a.trigger_type === 'stage_changed' ? column(a.trigger_value) : a.trigger_value})` : '';
    const conditions = a.conditions.map((c) => `${FIELDS[c.field]?.label.toLowerCase()} ${OPS[c.op]} ${c.field === 'stage' ? column(c.value) : FIELDS[c.field]?.options?.[c.value]?.toLowerCase() || c.value}`);
    return { when: trigger + filter, conditions: conditions.join(' e '), then: a.actions.map((x) => ACTIONS[x.type]?.label.toLowerCase()).join(', ') };
};

const AutomationList: React.FC<{ sessionId: string }> = ({ sessionId }) => {
    const [data, setData] = useState<Data | null>(null);
    const [editing, setEditing] = useState<Automation | null>(null);
    const [deleting, setDeleting] = useState<Automation | null>(null);
    const { showToast } = useToast();
    const base = `/api/sessions/${sessionId}/automations`;

    const load = useCallback(() => apiFetch<Data>(base).then(setData).catch((error) => showToast(error.message, 'error')), [base, showToast]);
    useEffect(() => {
        load();
    }, [load]);

    const attempt = async (action: () => Promise<unknown>, success?: string) => {
        try {
            await action();
            if (success) showToast(success, 'success');
            await load();
            return true;
        } catch (error) {
            showToast((error as Error).message, 'error', 6000);
            return false;
        }
    };

    if (!data) return <Loading />;
    if (editing) {
        const save = async (a: Automation) => {
            const ok = await attempt(() => (a.id ? apiPut(`${base}/${a.id}`, a) : apiPost(base, a)), a.id ? 'Automação salva.' : 'Automação criada desligada. Confira e ligue quando quiser.');
            if (ok) setEditing(null);
        };
        return <Editor initial={editing} data={data} onSave={save} onCancel={() => setEditing(null)} />;
    }

    return (
        <div className="space-y-5">
            <div className="flex justify-end">
                <button onClick={() => setEditing(BLANK)} className={primaryButton}>
                    <Icon name="add" size={18} /> Nova automação
                </button>
            </div>

            {data.items.length ? (
                <ul className="space-y-3">
                    {data.items.map((a) => {
                        const text = describe(a, data);
                        return (
                            <li key={a.id} className={`${cardClass} p-4 flex flex-wrap items-center gap-4`}>
                                <Toggle label={`Ligar ${a.name}`} checked={!!a.is_active} onChange={(active) => attempt(() => apiPut(`${base}/${a.id}/toggle`, { active }))} />
                                <div className="flex-1 min-w-[220px]">
                                    <p className="font-bold text-gray-900 dark:text-white">{a.name}</p>
                                    <p className="text-sm text-gray-600 dark:text-gray-300">
                                        <strong>Quando</strong> {text.when.toLowerCase()}
                                        {text.conditions && (
                                            <>
                                                , <strong>se</strong> {text.conditions}
                                            </>
                                        )}
                                        , <strong>então</strong> {text.then}.
                                    </p>
                                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{a.runs ? `Rodou ${a.runs} ${a.runs === 1 ? 'vez' : 'vezes'} em 30 dias, a última há ${timeAgo(a.last_run!)}` : 'Ainda não rodou'}</p>
                                </div>
                                <div className="flex gap-1">
                                    <button onClick={() => setEditing(a)} aria-label={`Editar ${a.name}`} className="p-2 text-gray-500 hover:text-primary">
                                        <Icon name="edit" size={20} />
                                    </button>
                                    <button onClick={() => setDeleting(a)} aria-label={`Excluir ${a.name}`} className="p-2 text-gray-500 hover:text-red-600">
                                        <Icon name="delete" size={20} />
                                    </button>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            ) : (
                <EmptyState icon="account_tree" title="Nenhuma automação" text="Escolha um modelo abaixo ou crie a sua. Toda automação começa desligada." />
            )}

            <section>
                <h2 className="font-bold text-gray-900 dark:text-white mb-2">Modelos prontos</h2>
                <div className="grid md:grid-cols-3 gap-3">
                    {TEMPLATES.map((t) => (
                        <button key={t.name} onClick={() => setEditing(t)} className={`${cardClass} p-4 text-left hover:border-primary transition-colors`}>
                            <Icon name={TRIGGERS[t.trigger_type].icon} className="text-primary" />
                            <p className="mt-1 font-semibold text-gray-800 dark:text-gray-100">{t.name}</p>
                        </button>
                    ))}
                </div>
            </section>

            {data.runs.length > 0 && (
                <section className={cardClass}>
                    <h2 className="p-4 font-bold text-gray-900 dark:text-white border-b border-gray-100 dark:border-gray-800">Últimas execuções</h2>
                    <ul className="divide-y divide-gray-100 dark:divide-gray-800 text-sm">
                        {data.runs.map((r) => (
                            <li key={r.id} className="px-4 py-2.5 flex flex-wrap justify-between gap-2 text-gray-700 dark:text-gray-200">
                                <span>
                                    <strong>{r.automation}</strong>, {r.customer || r.chat_id.split('@')[0]}
                                    {r.results.filter((x) => x.detail).map((x, i) => (
                                        <span key={i} className="block text-xs text-gray-500 dark:text-gray-400">
                                            {ACTIONS[x.type]?.label}: {x.detail}
                                        </span>
                                    ))}
                                </span>
                                <span>
                                    <strong className={STATUS[r.status]?.color}>{STATUS[r.status]?.label || r.status}</strong> · {timeAgo(r.created_at)}
                                </span>
                            </li>
                        ))}
                    </ul>
                </section>
            )}

            <ConfirmModal
                isOpen={!!deleting}
                onClose={() => setDeleting(null)}
                onConfirm={() => attempt(() => apiDelete(`${base}/${deleting!.id}`), 'Automação excluída.')}
                title="Excluir automação"
                message={`Excluir "${deleting?.name}" e o histórico dela?`}
                confirmText="Excluir"
                isDangerous
            />
        </div>
    );
};

export const Automations: React.FC = () => (
    <SessionPage icon="account_tree" title="Automações" description="Quando algo acontecer, o MultBot faz o resto.">
        {(sessionId) => <AutomationList sessionId={sessionId} />}
    </SessionPage>
);
