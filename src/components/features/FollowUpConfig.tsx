import React, { useState, useEffect } from 'react';
import { authFetch, getApiUrl } from '../../services/api';
import { useSocket } from '../../hooks/useSocket';
import { Icon } from '../ui/Icon';
import { TimeSelector } from './TimeSelector';

interface Step {
    id?: string;
    step_order: number;
    delay_seconds: number;
    message_content: string;
    message_type: 'text';
}

interface Sequence {
    id: string;
    session_id: string;
    name: string;
    trigger_type: string;
    trigger_value?: string;
    is_active: number;
    stepsCount?: number;
    created_at?: number;
}

interface Session {
    id: string;
    name: string;
}

export const FollowUpConfig: React.FC = () => {
    const [sessions, setSessions] = useState<Session[]>([]);
    const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(false);

    // Recovery Config State
    const [params, setParams] = useState({
        isEnabled: false,
        attempts: 1, // 1, 2, or 3
        delay1: 2,
        unit1: 'hours' as 'hours' | 'minutes',
        msg1: 'Olá! Conseguiu verificar a proposta acima?',
        delay2: 24,
        unit2: 'hours' as 'hours' | 'minutes',
        msg2: 'Oi, tudo bem? Ainda tem interesse?',
        delay3: 48,
        unit3: 'hours' as 'hours' | 'minutes',
        msg3: 'Olá! Como não tive retorno, vou encerrar por aqui.',
        goodbyeMsg: 'Entendo que não é o momento. Estou à disposição! Att.'
    });

    // --- SOCKET & INIT ---
    const fetchSessions = async () => {
        try {
            const res = await authFetch(getApiUrl('/api/sessions'));
            if (res.ok) {
                const data: Session[] = await res.json();
                setSessions(data);
                if (data.length > 0 && !selectedSessionId) setSelectedSessionId(data[0].id);
            }
        } catch (error) {
            console.error('Error loading sessions:', error);
        }
    };

    useEffect(() => {
        fetchSessions();
        const interval = setInterval(fetchSessions, 10000);
        return () => clearInterval(interval);
    }, [selectedSessionId]);

    useSocket({
        events: {
            sessions: (data: Session[]) => {
                setSessions(data);
                if (data.length > 0 && !selectedSessionId) setSelectedSessionId(data[0].id);
            }
        }
    });

    const loadRecoveryConfig = async () => {
        if (!selectedSessionId) return;
        setIsLoading(true);
        try {
            const res = await authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/followup/sequences`));
            if (res.ok) {
                const seqs: Sequence[] = await res.json();
                const recoverySeq = seqs.find((s) => s.trigger_type === 'INACTIVITY');

                if (recoverySeq) {
                    const stepsRes = await authFetch(
                        getApiUrl(`/api/sessions/${selectedSessionId}/followup/sequences/${recoverySeq.id}/steps`)
                    );
                    const steps: Step[] = await stepsRes.json();

                    const newParams: any = { ...params, isEnabled: !!recoverySeq.is_active };

                    let attemptCount = 0;
                    steps.forEach((s, i) => {
                        // Determine unit logic
                        const isHours = s.delay_seconds % 3600 === 0;
                        const val = isHours ? s.delay_seconds / 3600 : Math.round(s.delay_seconds / 60);
                        const unit = isHours ? 'hours' : 'minutes';

                        if (i === 0) {
                            newParams.delay1 = val;
                            newParams.unit1 = unit;
                            newParams.msg1 = s.message_content;
                            attemptCount = 1;
                        }
                        if (i === 1) {
                            if (steps.length === 2 && s.message_content === params.goodbyeMsg) {
                                newParams.goodbyeMsg = s.message_content;
                            } else if (steps.length === 2) {
                                newParams.goodbyeMsg = s.message_content;
                            } else {
                                newParams.delay2 = val;
                                newParams.unit2 = unit;
                                newParams.msg2 = s.message_content;
                                attemptCount = 2;
                            }
                        }
                        if (i === 2) {
                            if (steps.length === 3) {
                                newParams.goodbyeMsg = s.message_content;
                            } else {
                                newParams.delay3 = val;
                                newParams.unit3 = unit;
                                newParams.msg3 = s.message_content;
                                attemptCount = 3;
                            }
                        }
                        if (i === 3) {
                            newParams.goodbyeMsg = s.message_content;
                        }
                    });

                    // Fallbacks for attempt count calculation if standard heuristics fail
                    if (steps.length === 2 && attemptCount < 1) attemptCount = 1;
                    if (steps.length > attemptCount + 1 && attemptCount < 3) attemptCount = steps.length - 1;

                    newParams.attempts = attemptCount;
                    setParams(newParams);
                }
            }
        } catch (e) {
            console.error('Error loading config', e);
        }
        setIsLoading(false);
    };

    useEffect(() => {
        if (selectedSessionId) loadRecoveryConfig();
    }, [selectedSessionId]);

    const handleSave = async () => {
        if (!selectedSessionId) return;
        setIsLoading(true);

        const res = await authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/followup/sequences`));
        const seqs: Sequence[] = await res.json();
        const existing = seqs.find((s) => s.trigger_type === 'INACTIVITY');
        if (existing) {
            await authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/followup/sequences/${existing.id}`), {
                method: 'DELETE'
            });
        }

        if (!params.isEnabled) {
            setIsLoading(false);
            return;
        }

        const createRes = await authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/followup/sequences`), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'Recuperação de Vendas (Auto)', trigger_type: 'INACTIVITY' })
        });
        const newSeq = await createRes.json();

        const stepsToSave: Partial<Step>[] = [];

        const getSeconds = (val: number, unit: string) => (unit === 'hours' ? val * 3600 : val * 60);

        stepsToSave.push({
            step_order: 0,
            delay_seconds: getSeconds(params.delay1, params.unit1),
            message_content: params.msg1,
            message_type: 'text'
        });

        if (params.attempts >= 2) {
            stepsToSave.push({
                step_order: 1,
                delay_seconds: getSeconds(params.delay2, params.unit2),
                message_content: params.msg2,
                message_type: 'text'
            });
        }

        if (params.attempts >= 3) {
            stepsToSave.push({
                step_order: 2,
                delay_seconds: getSeconds(params.delay3, params.unit3),
                message_content: params.msg3,
                message_type: 'text'
            });
        }

        stepsToSave.push({
            step_order: stepsToSave.length,
            delay_seconds: 60,
            message_content: params.goodbyeMsg,
            message_type: 'text'
        });

        await authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/followup/sequences/${newSeq.id}/steps`), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ steps: stepsToSave })
        });

        await authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/followup/sequences/${newSeq.id}`), {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ is_active: 1 })
        });

        setIsLoading(false);
    };

    // Modern Time Selector Component with Unit Toggle (Moved to external file)

    return (
        <div className="flex flex-col h-full bg-[#f8fafc] dark:bg-[#0b1120] -m-4 sm:-m-6 relative overflow-hidden font-sans">
            {/* ENTERPRISE HEADER */}
            <div className="flex items-center justify-between px-6 py-3 bg-white dark:bg-[#1e293b] border-b border-gray-200 dark:border-gray-800 z-10 shrink-0 shadow-sm">
                <div className="flex items-center gap-3">
                    <div className="w-8 h-8 bg-gradient-to-br from-emerald-500 to-teal-600 rounded-lg flex items-center justify-center text-white shadow-lg shadow-emerald-500/20">
                        <Icon name="autorenew" size={18} />
                    </div>
                    <div>
                        <h1 className="text-base font-bold text-gray-800 dark:text-gray-100 tracking-tight">
                            Enterprise Recovery
                        </h1>
                        <p className="text-[10px] text-gray-500 uppercase font-semibold tracking-wider">
                            Automated Inactivity Workflow
                        </p>
                    </div>
                </div>
                <select
                    value={selectedSessionId || ''}
                    onChange={(e) => setSelectedSessionId(e.target.value)}
                    className="bg-gray-50 dark:bg-gray-800 border-0 text-gray-700 dark:text-gray-200 text-xs font-medium rounded-md px-3 py-1.5 outline-none hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                >
                    {sessions.map((s) => (
                        <option key={s.id} value={s.id}>
                            {s.name || 'Bot Sem Nome'}
                        </option>
                    ))}
                </select>
            </div>

            {/* MAIN WORKSPACE - FULL WIDTH HORIZONTAL */}
            <div className="flex-1 p-4 bg-gray-50 dark:bg-[#0f172a] overflow-hidden flex flex-col">
                <div className="w-full h-full flex flex-col gap-4">
                    {/* TOOLBAR */}
                    <div className="flex items-center justify-between bg-white dark:bg-[#1e293b] p-2 pr-4 rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm shrink-0">
                        <div className="flex items-center gap-6 pl-2">
                            {/* TOGGLE */}
                            <label className="flex items-center gap-3 cursor-pointer group p-2 hover:bg-gray-50 dark:hover:bg-gray-800/50 rounded-lg transition-colors">
                                <div
                                    className={`w-9 h-5 rounded-full relative transition-colors duration-300 ${params.isEnabled ? 'bg-emerald-500' : 'bg-gray-200 dark:bg-gray-600'}`}
                                >
                                    <input
                                        type="checkbox"
                                        checked={params.isEnabled}
                                        onChange={(e) => setParams({ ...params, isEnabled: e.target.checked })}
                                        className="sr-only"
                                    />
                                    <div
                                        className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow-md transition-transform duration-300 ${params.isEnabled ? 'translate-x-4' : 'translate-x-0'}`}
                                    />
                                </div>
                                <span className="text-xs font-bold text-gray-600 dark:text-gray-300 group-hover:text-gray-900 dark:group-hover:text-white uppercase tracking-wide">
                                    Status: {params.isEnabled ? 'Ativo' : 'Pausado'}
                                </span>
                            </label>

                            {params.isEnabled && (
                                <>
                                    <div className="h-6 w-px bg-gray-200 dark:bg-gray-700" />
                                    {/* ATTEMPTS SELECTOR */}
                                    <div className="flex items-center gap-2">
                                        <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">
                                            Sequência:
                                        </span>
                                        <div className="flex p-0.5 bg-gray-100 dark:bg-gray-800 rounded-md border border-gray-200 dark:border-gray-700">
                                            {[1, 2, 3].map((num) => (
                                                <button
                                                    key={num}
                                                    onClick={() => setParams({ ...params, attempts: num })}
                                                    className={`px-3 py-1 text-[10px] font-bold rounded-[4px] transition-all ${params.attempts === num ? 'bg-white dark:bg-gray-700 text-emerald-600 shadow-sm' : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'}`}
                                                >
                                                    {num}x
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                </>
                            )}
                        </div>

                        <button
                            onClick={handleSave}
                            disabled={isLoading}
                            className="px-4 py-1.5 bg-gray-900 hover:bg-black dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200 text-white rounded-lg font-bold text-xs shadow-lg flex items-center gap-2 transition-all hover:-translate-y-0.5"
                        >
                            {isLoading ? (
                                <Icon name="refresh" className="animate-spin" size={14} />
                            ) : (
                                <Icon name="save" size={14} />
                            )}
                            SAVE CHANGES
                        </button>
                    </div>

                    {/* HORIZONTAL TIMELINE VIEW */}
                    {params.isEnabled && (
                        <div className="flex-1 flex gap-0 min-h-0 items-stretch overflow-x-auto custom-scrollbar pb-2">
                            {/* CONNECTOR LINE LAYER */}
                            {/* We can simulate a continuous timeline by removing gaps and using borders */}

                            {/* CARD 1 */}
                            <div className="flex-1 min-w-[300px] flex flex-col group">
                                {/* TIMELINE HEADER */}
                                <div className="h-10 flex items-center relative">
                                    <div className="w-full h-0.5 bg-gray-200 dark:bg-gray-700 absolute top-1/2 left-0 right-0" />
                                    <div className="absolute left-6 w-3 h-3 bg-emerald-500 rounded-full border-2 border-white dark:border-[#0f172a] z-10 box-content shadow-sm" />
                                    <span className="absolute left-12 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30 px-2 py-0.5 rounded-full uppercase tracking-wide">
                                        Start
                                    </span>
                                </div>

                                <div className="flex-1 bg-white dark:bg-[#1e293b] rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm flex flex-col mr-4 hover:border-emerald-400 transition-colors duration-300 relative overflow-hidden">
                                    <div className="absolute top-0 left-0 w-1 h-full bg-emerald-500" />
                                    <div className="p-4 border-b border-gray-100 dark:border-gray-700/50 flex justify-between items-start bg-gray-50/50 dark:bg-gray-800/30">
                                        <div className="flex flex-col">
                                            <span className="text-xs font-bold text-gray-900 dark:text-white flex items-center gap-2">
                                                Cobrança Inicial
                                                <Icon name="verified" size={14} className="text-emerald-500" />
                                            </span>
                                            <span className="text-[10px] text-gray-400 mt-0.5">
                                                Primeiro contato após silêncio
                                            </span>
                                        </div>
                                        <TimeSelector
                                            value={params.delay1}
                                            unit={params.unit1}
                                            onChangeValue={(v) => setParams({ ...params, delay1: v })}
                                            onChangeUnit={(u) => setParams({ ...params, unit1: u })}
                                            label="Aguardar"
                                        />
                                    </div>
                                    <div className="p-4 flex-1 flex flex-col">
                                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-2">
                                            Mensagem do Bot
                                        </label>
                                        <textarea
                                            value={params.msg1}
                                            onChange={(e) => setParams({ ...params, msg1: e.target.value })}
                                            className="flex-1 w-full bg-white dark:bg-[#0f172a] border border-gray-100 dark:border-gray-700 rounded-lg p-3 text-xs leading-relaxed resize-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none transition-all text-gray-600 dark:text-gray-300"
                                            placeholder="Digite a mensagem..."
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* CARD 2 */}
                            {params.attempts >= 2 && (
                                <div className="flex-1 min-w-[300px] flex flex-col group animate-fade-in-right delay-75">
                                    <div className="h-10 flex items-center relative">
                                        <div className="w-full h-0.5 bg-gray-200 dark:bg-gray-700 absolute top-1/2 left-0 right-0" />
                                        <div className="absolute left-0 w-full h-full flex items-center justify-center pointer-events-none">
                                            {/* Center connector decoration if needed */}
                                        </div>
                                        <div className="absolute left-6 w-2 h-2 bg-gray-300 dark:bg-gray-600 rounded-full z-10" />
                                    </div>

                                    <div className="flex-1 bg-white dark:bg-[#1e293b] rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm flex flex-col mr-4 hover:border-blue-400 transition-colors duration-300 relative overflow-hidden">
                                        <div className="absolute top-0 left-0 w-1 h-full bg-blue-500" />
                                        <div className="p-4 border-b border-gray-100 dark:border-gray-700/50 flex justify-between items-start bg-gray-50/50 dark:bg-gray-800/30">
                                            <div className="flex flex-col">
                                                <span className="text-xs font-bold text-gray-900 dark:text-white">
                                                    Segunda Tentativa
                                                </span>
                                                <span className="text-[10px] text-gray-400 mt-0.5">
                                                    Insistência leve
                                                </span>
                                            </div>
                                            <TimeSelector
                                                value={params.delay2}
                                                unit={params.unit2}
                                                onChangeValue={(v) => setParams({ ...params, delay2: v })}
                                                onChangeUnit={(u) => setParams({ ...params, unit2: u })}
                                                label="Adicional"
                                            />
                                        </div>
                                        <div className="p-4 flex-1 flex flex-col">
                                            <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-2">
                                                Mensagem do Bot
                                            </label>
                                            <textarea
                                                value={params.msg2}
                                                onChange={(e) => setParams({ ...params, msg2: e.target.value })}
                                                className="flex-1 w-full bg-white dark:bg-[#0f172a] border border-gray-100 dark:border-gray-700 rounded-lg p-3 text-xs leading-relaxed resize-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none transition-all text-gray-600 dark:text-gray-300"
                                            />
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* CARD 3 */}
                            {params.attempts >= 3 && (
                                <div className="flex-1 min-w-[300px] flex flex-col group animate-fade-in-right delay-150">
                                    <div className="h-10 flex items-center relative">
                                        <div className="w-full h-0.5 bg-gray-200 dark:bg-gray-700 absolute top-1/2 left-0 right-0" />
                                        <div className="absolute left-6 w-2 h-2 bg-gray-300 dark:bg-gray-600 rounded-full z-10" />
                                    </div>

                                    <div className="flex-1 bg-white dark:bg-[#1e293b] rounded-xl border border-gray-200 dark:border-gray-700 shadow-sm flex flex-col mr-4 hover:border-amber-400 transition-colors duration-300 relative overflow-hidden">
                                        <div className="absolute top-0 left-0 w-1 h-full bg-amber-500" />
                                        <div className="p-4 border-b border-gray-100 dark:border-gray-700/50 flex justify-between items-start bg-gray-50/50 dark:bg-gray-800/30">
                                            <div className="flex flex-col">
                                                <span className="text-xs font-bold text-gray-900 dark:text-white">
                                                    Ultimato
                                                </span>
                                                <span className="text-[10px] text-gray-400 mt-0.5">Última chance</span>
                                            </div>
                                            <TimeSelector
                                                value={params.delay3}
                                                unit={params.unit3}
                                                onChangeValue={(v) => setParams({ ...params, delay3: v })}
                                                onChangeUnit={(u) => setParams({ ...params, unit3: u })}
                                                label="Adicional"
                                            />
                                        </div>
                                        <div className="p-4 flex-1 flex flex-col">
                                            <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-2">
                                                Mensagem do Bot
                                            </label>
                                            <textarea
                                                value={params.msg3}
                                                onChange={(e) => setParams({ ...params, msg3: e.target.value })}
                                                className="flex-1 w-full bg-white dark:bg-[#0f172a] border border-gray-100 dark:border-gray-700 rounded-lg p-3 text-xs leading-relaxed resize-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 outline-none transition-all text-gray-600 dark:text-gray-300"
                                            />
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* GOODBYE CARD */}
                            <div className="flex-1 min-w-[300px] flex flex-col opacity-80 hover:opacity-100 transition-opacity">
                                <div className="h-10 flex items-center relative">
                                    <div className="w-1/2 h-0.5 bg-gray-200 dark:bg-gray-700 absolute top-1/2 left-0" />
                                    <div className="absolute left-6 w-3 h-3 bg-gray-400 rounded-full z-10" />
                                    <span className="absolute left-12 text-[10px] font-bold text-gray-400 uppercase tracking-wide">
                                        End
                                    </span>
                                </div>
                                <div className="flex-1 bg-gray-50 dark:bg-[#151f32] rounded-xl border border-gray-200 dark:border-gray-800 shadow-inner flex flex-col relative overflow-hidden">
                                    <div className="p-4 border-b border-gray-200 dark:border-gray-800 flex items-center gap-2">
                                        <div className="p-1.5 bg-gray-200 dark:bg-gray-700 rounded-md text-gray-500">
                                            <Icon name="logout" size={12} />
                                        </div>
                                        <div className="flex flex-col">
                                            <span className="text-xs font-bold text-gray-500 dark:text-gray-400">
                                                Encerramento
                                            </span>
                                            <span className="text-[10px] text-gray-400">Mensagem de despedida</span>
                                        </div>
                                    </div>
                                    <div className="p-4 flex-1 flex flex-col">
                                        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-2">
                                            Texto Final
                                        </label>
                                        <textarea
                                            value={params.goodbyeMsg}
                                            onChange={(e) => setParams({ ...params, goodbyeMsg: e.target.value })}
                                            className="flex-1 w-full bg-white dark:bg-[#0f172a] border border-gray-200 dark:border-gray-700 rounded-lg p-3 text-xs italic resize-none focus:ring-1 focus:ring-gray-300 outline-none transition-all text-gray-500"
                                            placeholder="Mensagem final..."
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* Force spacer to prevent last card clip */}
                            <div className="w-4 shrink-0" />
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
