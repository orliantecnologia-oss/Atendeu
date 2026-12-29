import React, { useCallback, useEffect, useState } from 'react';
import { apiFetch, apiPut } from '../../services/api';
import { useToast } from '../../contexts/ToastContext';
import { Icon } from '../ui/Icon';
import { Loading } from '../ui/Loading';
import { cardClass, inputClass, primaryButton, SessionPage, Toggle } from '../ui/SessionPage';

interface Day {
    open: boolean;
    start: string;
    end: string;
}
interface Settings {
    hours: { enabled: boolean; mode: 'ai' | 'message'; message: string; days: Day[] };
    pacing: { windowEnabled: boolean; start: string; end: string; sunday: boolean; dailyLimit: number; warmupSince: number | null };
    aiBudgetUsd: number;
    guardrails: boolean;
}
interface Status {
    sending: { ok: boolean; sentToday: number; cap: number | null; reason?: string };
    monthCost: number;
}

const WEEK = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const DEFAULTS: Settings = {
    hours: {
        enabled: false,
        mode: 'ai',
        message: 'Olá! No momento estamos fechados. Abrimos {abertura} e respondemos você assim que chegarmos.',
        days: WEEK.map((_, i) => ({ open: i > 0 && i < 6, start: '08:00', end: '18:00' }))
    },
    pacing: { windowEnabled: false, start: '08:00', end: '20:00', sunday: false, dailyLimit: 0, warmupSince: null },
    aiBudgetUsd: 0,
    guardrails: true
};

const Section: React.FC<{ icon: string; title: string; text: string; action?: React.ReactNode; children?: React.ReactNode }> = ({ icon, title, text, action, children }) => (
    <section className={`${cardClass} p-5`}>
        <div className="flex items-start justify-between gap-4">
            <div className="flex gap-3">
                <Icon name={icon} className="text-primary mt-0.5" />
                <div>
                    <h2 className="font-bold text-gray-900 dark:text-white">{title}</h2>
                    <p className="text-sm text-gray-500 dark:text-gray-400">{text}</p>
                </div>
            </div>
            {action}
        </div>
        {children && <div className="mt-4 space-y-4">{children}</div>}
    </section>
);

const Row: React.FC<{ title: string; text?: string; children: React.ReactNode }> = ({ title, text, children }) => (
    <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
            <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">{title}</p>
            {text && <p className="text-xs text-gray-500 dark:text-gray-400 max-w-xl">{text}</p>}
        </div>
        {children}
    </div>
);

const ProtectionForm: React.FC<{ sessionId: string }> = ({ sessionId }) => {
    const [form, setForm] = useState<Settings | null>(null);
    const [status, setStatus] = useState<Status | null>(null);
    const [saving, setSaving] = useState(false);
    const { showToast } = useToast();
    const path = `/api/sessions/${sessionId}/protection`;

    const load = useCallback(async () => {
        try {
            const data = await apiFetch<any>(path);
            setStatus(data);
            setForm({
                hours: { ...DEFAULTS.hours, ...data.hours, message: data.hours?.message || DEFAULTS.hours.message },
                pacing: { ...DEFAULTS.pacing, ...data.pacing },
                aiBudgetUsd: data.aiBudgetUsd,
                guardrails: data.guardrails
            });
        } catch (error) {
            showToast((error as Error).message, 'error');
        }
    }, [path, showToast]);
    useEffect(() => {
        load();
    }, [load]);

    if (!form || !status) return <Loading />;

    const setHours = (changes: Partial<Settings['hours']>) => setForm({ ...form, hours: { ...form.hours, ...changes } });
    const setDay = (index: number, changes: Partial<Day>) => setHours({ days: form.hours.days.map((d, i) => (i === index ? { ...d, ...changes } : d)) });
    const setPacing = (changes: Partial<Settings['pacing']>) => setForm({ ...form, pacing: { ...form.pacing, ...changes } });

    const save = async () => {
        setSaving(true);
        try {
            await apiPut(path, form);
            showToast('Ajustes salvos.', 'success');
            await load();
        } catch (error) {
            showToast((error as Error).message, 'error', 6000);
        } finally {
            setSaving(false);
        }
    };

    const { sending, monthCost } = status;
    return (
        <div className="space-y-4 pb-20">
            <Section
                icon="verified_user"
                title="Conferência das respostas"
                text="Antes de enviar, confere preços, descontos e frete com o seu catálogo e a base; tira repetições e códigos internos; e para o robô quando o outro lado também é um robô."
                action={<Toggle label="Conferência das respostas" checked={form.guardrails} onChange={(guardrails) => setForm({ ...form, guardrails })} />}
            />

            <Section
                icon="schedule"
                title="Horário de atendimento"
                text="A IA passa a informar quando a equipe está disponível."
                action={<Toggle label="Horário de atendimento" checked={form.hours.enabled} onChange={(enabled) => setHours({ enabled })} />}
            >
                {form.hours.enabled && (
                    <>
                        <div className="space-y-2">
                            {WEEK.map((name, i) => {
                                const day = form.hours.days[i];
                                return (
                                    <div key={name} className="flex flex-wrap items-center gap-3">
                                        <Toggle label={`Abrir ${name}`} checked={day.open} onChange={(open) => setDay(i, { open })} />
                                        <span className="w-20 text-sm font-semibold text-gray-700 dark:text-gray-200">{name}</span>
                                        {day.open ? (
                                            <div className="flex items-center gap-3">
                                                <input type="time" aria-label={`${name}: abre`} value={day.start} onChange={(e) => setDay(i, { start: e.target.value })} className={`${inputClass} !w-32`} />
                                                <span className="text-sm text-gray-500">às</span>
                                                <input type="time" aria-label={`${name}: fecha`} value={day.end} onChange={(e) => setDay(i, { end: e.target.value })} className={`${inputClass} !w-32`} />
                                            </div>
                                        ) : (
                                            <span className="text-sm text-gray-500 dark:text-gray-400">Fechado</span>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                        <Row title="Com a empresa fechada">
                            <select aria-label="Com a empresa fechada" value={form.hours.mode} onChange={(e) => setHours({ mode: e.target.value as 'ai' | 'message' })} className={`${inputClass} sm:!w-96`}>
                                <option value="ai">A IA continua atendendo e avisa o horário da equipe</option>
                                <option value="message">Só envia um aviso e responde quando abrir</option>
                            </select>
                        </Row>
                        {form.hours.mode === 'message' && (
                            <label className="block text-sm font-semibold text-gray-800 dark:text-gray-100">
                                Aviso
                                <textarea rows={2} value={form.hours.message} onChange={(e) => setHours({ message: e.target.value })} className={`${inputClass} mt-1 font-normal`} />
                                <span className="text-xs font-normal text-gray-500">{'{abertura} vira, por exemplo, "amanhã às 08:00".'}</span>
                            </label>
                        )}
                    </>
                )}
            </Section>

            <Section icon="speed" title="Ritmo de envio" text="Vale para disparos, follow-ups e automações com quem não está conversando agora. Reduz o risco de bloqueio do número.">
                <Row
                    title="Aquecer número novo"
                    text="Limita a 20 envios por dia e sobe aos poucos: 50 após 4 dias, 100 após 8, 200 após 15 e livre após 31."
                >
                    <Toggle label="Aquecer número novo" checked={!!form.pacing.warmupSince} onChange={(on) => setPacing({ warmupSince: on ? Date.now() : null })} />
                </Row>
                <Row title="Limite de envios por dia" text="0 deixa sem limite.">
                    <input type="number" min={0} aria-label="Limite de envios por dia" value={form.pacing.dailyLimit} onChange={(e) => setPacing({ dailyLimit: Number(e.target.value) })} className={`${inputClass} !w-32`} />
                </Row>
                <Row title="Enviar só em horário comercial" text="Fora da janela, as campanhas esperam e continuam sozinhas.">
                    <Toggle label="Enviar só em horário comercial" checked={form.pacing.windowEnabled} onChange={(windowEnabled) => setPacing({ windowEnabled })} />
                </Row>
                {form.pacing.windowEnabled && (
                    <div className="flex flex-wrap items-center gap-3">
                        <input type="time" aria-label="Início dos envios" value={form.pacing.start} onChange={(e) => setPacing({ start: e.target.value })} className={`${inputClass} !w-32`} />
                        <span className="text-sm text-gray-500">às</span>
                        <input type="time" aria-label="Fim dos envios" value={form.pacing.end} onChange={(e) => setPacing({ end: e.target.value })} className={`${inputClass} !w-32`} />
                        <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200">
                            <input type="checkbox" checked={form.pacing.sunday} onChange={(e) => setPacing({ sunday: e.target.checked })} /> Incluir domingo
                        </label>
                    </div>
                )}
                <p className="text-sm text-gray-600 dark:text-gray-300">
                    Hoje: <strong>{sending.sentToday}</strong> {sending.sentToday === 1 ? 'envio' : 'envios'}
                    {sending.cap !== null && <> de {sending.cap}</>}.{!sending.ok && ` Parado agora: ${sending.reason}.`}
                </p>
            </Section>

            <Section icon="savings" title="Limite de gasto com IA" text="Ao chegar em 80% você é avisado. No limite, a IA para e os clientes recebem um aviso de que serão atendidos.">
                <Row title="Limite por mês, em dólares" text={`Gasto neste mês: US$ ${monthCost.toFixed(2).replace('.', ',')}. 0 deixa sem limite.`}>
                    <input type="number" min={0} step="0.5" aria-label="Limite por mês, em dólares" value={form.aiBudgetUsd} onChange={(e) => setForm({ ...form, aiBudgetUsd: Number(e.target.value) })} className={`${inputClass} !w-32`} />
                </Row>
            </Section>

            <div className="flex justify-end">
                <button onClick={save} disabled={saving} className={primaryButton}>
                    <Icon name="save" size={18} /> {saving ? 'Salvando...' : 'Salvar ajustes'}
                </button>
            </div>
        </div>
    );
};

export const ProtectionConfig: React.FC = () => (
    <SessionPage icon="shield" title="Proteção & Ritmo" description="O que a IA pode dizer, quando atende, quanto envia e quanto gasta.">
        {(sessionId) => <ProtectionForm sessionId={sessionId} />}
    </SessionPage>
);
