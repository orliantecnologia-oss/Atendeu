import React, { useState, useEffect } from 'react';
import { authFetch, getApiUrl } from '../../services/api';
import { useSocket } from '../../hooks/useSocket';
import { Icon } from '../ui/Icon';

interface Step {
    id: string;
    sequence_id: string;
    step_order: number;
    delay_seconds: number;
    delay_min?: number;
    delay_max?: number;
    is_random_delay?: number;
    message_content: string;
    message_type: 'text' | 'image' | 'audio' | 'video';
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

export const ReactiveFunnels: React.FC = () => {
    const [sessions, setSessions] = useState<Session[]>([]);
    const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
    const [sequences, setSequences] = useState<Sequence[]>([]);
    const [selectedSeq, setSelectedSeq] = useState<Sequence | null>(null);
    const [steps, setSteps] = useState<Step[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [isSaving, setIsSaving] = useState(false);

    // Initial Fetch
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

    const fetchSequences = async () => {
        if (!selectedSessionId) return;
        setIsLoading(true);
        try {
            const res = await authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/followup/sequences`));
            if (res.ok) {
                const data: Sequence[] = await res.json();
                // Filter only KEYWORD triggers for this view
                setSequences(data.filter(s => s.trigger_type === 'KEYWORD'));
            }
        } catch (e) {
            console.error(e);
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        fetchSessions();
    }, []);

    useEffect(() => {
        if (selectedSessionId) {
            fetchSequences();
            setSelectedSeq(null);
            setSteps([]);
        }
    }, [selectedSessionId]);

    const handleCreateSequence = async () => {
        if (!selectedSessionId) return;
        const name = prompt('Nome do novo funil reativo:');
        if (!name) return;

        try {
            const res = await authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/followup/sequences`), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name, trigger_type: 'KEYWORD' })
            });
            if (res.ok) {
                fetchSequences();
            }
        } catch (e) {
            console.error(e);
        }
    };

    const handleSelectSequence = async (seq: Sequence) => {
        setSelectedSeq(seq);
        try {
            const res = await authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/followup/sequences/${seq.id}/steps`));
            if (res.ok) {
                setSteps(await res.json());
            }
        } catch (e) {
            console.error(e);
        }
    };

    const handleDeleteSequence = async (id: string) => {
        if (!confirm('Excluir este funil permanentemente?')) return;
        try {
            await authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/followup/sequences/${id}`), { method: 'DELETE' });
            fetchSequences();
            if (selectedSeq?.id === id) setSelectedSeq(null);
        } catch (e) {
            console.error(e);
        }
    };

    const handleAddStep = () => {
        const newStep: Step = {
            id: `temp_${Date.now()}`,
            sequence_id: selectedSeq!.id,
            step_order: steps.length,
            delay_seconds: 60,
            delay_min: 10,
            delay_max: 30,
            is_random_delay: 0,
            message_content: '',
            message_type: 'text'
        };
        setSteps([...steps, newStep]);
    };

    const handleRemoveStep = (index: number) => {
        setSteps(steps.filter((_, i) => i !== index));
    };

    const handleSaveSteps = async () => {
        if (!selectedSeq || !selectedSessionId) return;
        setIsSaving(true);
        try {
            // Update sequence info (keywords)
            await authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/followup/sequences/${selectedSeq.id}`), {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ 
                    trigger_value: selectedSeq.trigger_value,
                    is_active: selectedSeq.is_active 
                })
            });

            // Save steps
            const res = await authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/followup/sequences/${selectedSeq.id}/steps`), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ steps })
            });
            if (res.ok) {
                alert('✅ Funil salvo com sucesso!');
                fetchSequences();
            }
        } catch (e) {
            console.error(e);
            alert('Erro ao salvar funil');
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <div className="flex flex-col h-full bg-[#f8fafc] dark:bg-[#0b1120] -m-4 sm:-m-6 relative overflow-hidden font-sans">
            {/* HEADER */}
            <div className="flex items-center justify-between px-6 py-4 bg-white dark:bg-[#1e293b] border-b border-gray-200 dark:border-gray-800 z-10 shrink-0 shadow-sm">
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-gradient-to-br from-primary to-purple-600 rounded-xl flex items-center justify-center text-white shadow-lg shadow-primary/20">
                        <Icon name="center_focus_strong" size={20} />
                    </div>
                    <div>
                        <h1 className="text-lg font-black text-gray-800 dark:text-gray-100 tracking-tight">
                            Funis Reativos
                        </h1>
                        <p className="text-[10px] text-gray-500 uppercase font-bold tracking-widest flex items-center gap-1">
                            <span className="w-1.5 h-1.5 bg-emerald-500 rounded-full animate-pulse" /> Gatilhos por Palavra-Chave
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-4">
                    <select
                        value={selectedSessionId || ''}
                        onChange={(e) => setSelectedSessionId(e.target.value)}
                        className="bg-gray-100 dark:bg-gray-800 border-0 text-gray-700 dark:text-gray-200 text-xs font-bold rounded-xl px-4 py-2 outline-none hover:bg-gray-200 dark:hover:bg-gray-700 transition-all cursor-pointer"
                    >
                        {sessions.map((s) => (
                            <option key={s.id} value={s.id}>
                                📱 {s.name || 'Conexão Ativa'}
                            </option>
                        ))}
                    </select>
                    
                    <button 
                        onClick={handleCreateSequence}
                        className="bg-primary hover:bg-primary-dark text-white px-4 py-2 rounded-xl text-xs font-black shadow-lg shadow-primary/20 transition-all flex items-center gap-2 hover:-translate-y-0.5 active:scale-95"
                    >
                        <Icon name="add" size={18} /> NOVO FUNIL
                    </button>
                </div>
            </div>

            <div className="flex-1 flex overflow-hidden">
                {/* SIDEBAR: Sequences List */}
                <div className="w-72 border-r border-gray-200 dark:border-gray-800 bg-white/50 dark:bg-gray-900/50 flex flex-col shrink-0">
                    <div className="p-4 overflow-y-auto custom-scrollbar flex-1 flex flex-col gap-2">
                        {sequences.length === 0 ? (
                            <div className="flex flex-col items-center justify-center py-10 text-center opacity-40">
                                <Icon name="sentiment_dissatisfied" size={32} />
                                <p className="text-xs font-bold mt-2">Nenhum funil criado.</p>
                            </div>
                        ) : (
                            sequences.map(seq => (
                                <button
                                    key={seq.id}
                                    onClick={() => handleSelectSequence(seq)}
                                    className={`group flex items-center justify-between p-3 rounded-xl border transition-all text-left ${
                                        selectedSeq?.id === seq.id 
                                        ? 'bg-white dark:bg-gray-800 border-primary shadow-md ring-1 ring-primary/20' 
                                        : 'bg-transparent border-transparent hover:bg-white/50 dark:hover:bg-gray-800/30 text-gray-500'
                                    }`}
                                >
                                    <div className="flex flex-col min-w-0">
                                        <span className={`text-xs font-black truncate ${selectedSeq?.id === seq.id ? 'text-primary' : 'dark:text-gray-300'}`}>
                                            {seq.name}
                                        </span>
                                        <span className="text-[10px] opacity-60 flex items-center gap-1">
                                            <Icon name="timer" size={10} /> {seq.stepsCount || 0} passos
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                        <button 
                                            onClick={(e) => { e.stopPropagation(); handleDeleteSequence(seq.id); }}
                                            className="p-1 hover:text-red-500 transition-colors"
                                        >
                                            <Icon name="delete" size={14} />
                                        </button>
                                    </div>
                                </button>
                            ))
                        )}
                    </div>
                </div>

                {/* MAIN EDITOR */}
                <div className="flex-1 flex flex-col bg-[#f1f5f9] dark:bg-[#0f172a] overflow-hidden p-6">
                    {selectedSeq ? (
                        <div className="flex flex-col h-full gap-6 max-w-4xl mx-auto w-full animate-fade-in">
                            
                            {/* SEQUENCE CONFIG CARD */}
                            <div className="bg-white dark:bg-[#1e293b] p-6 rounded-3xl border border-gray-200 dark:border-gray-800 shadow-xl shadow-gray-200/50 dark:shadow-none">
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div className="flex flex-col gap-2">
                                        <label className="text-[10px] font-black uppercase text-gray-400 tracking-widest flex items-center gap-2">
                                            <Icon name="key" size={14} className="text-primary" /> Palavras-Chave de Ativação
                                        </label>
                                        <input 
                                            type="text"
                                            value={selectedSeq.trigger_value || ''}
                                            onChange={(e) => setSelectedSeq({...selectedSeq, trigger_value: e.target.value})}
                                            placeholder="Ex: preço, catálogo, saber mais"
                                            className="bg-gray-50 dark:bg-gray-900 border border-gray-100 dark:border-gray-800 rounded-2xl px-4 py-3 text-sm font-bold focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all dark:text-white"
                                        />
                                        <p className="text-[10px] text-gray-400 italic">Separe por vírgula. O robô dispara o funil se encontrar uma delas.</p>
                                    </div>

                                    <div className="flex flex-col gap-2 justify-center">
                                         <label className="flex items-center gap-3 cursor-pointer p-4 bg-gray-50 dark:bg-gray-900/50 rounded-2xl border border-gray-100 dark:border-gray-800 transition-all hover:border-emerald-500/30">
                                            <div className={`w-10 h-6 rounded-full relative transition-colors ${selectedSeq.is_active ? 'bg-emerald-500' : 'bg-gray-300 dark:bg-gray-700'}`}>
                                                <input 
                                                    type="checkbox" 
                                                    className="sr-only" 
                                                    checked={selectedSeq.is_active === 1}
                                                    onChange={(e) => setSelectedSeq({...selectedSeq, is_active: e.target.checked ? 1 : 0})}
                                                />
                                                <div className={`absolute top-1 left-1 w-4 h-4 bg-white rounded-full transition-transform ${selectedSeq.is_active ? 'translate-x-4' : ''}`} />
                                            </div>
                                            <span className="text-xs font-black dark:text-gray-300">FUNIL ATIVADO</span>
                                         </label>
                                    </div>
                                </div>
                            </div>

                            {/* STEPS LIST */}
                            <div className="flex-1 overflow-y-auto custom-scrollbar flex flex-col gap-4">
                                <div className="flex items-center justify-between sticky top-0 bg-[#f1f5f9] dark:bg-[#0f172a] py-2 z-10">
                                    <h2 className="text-xs font-black uppercase text-gray-400 tracking-widest flex items-center gap-2">
                                        <Icon name="format_list_numbered" size={16} /> Fluxo de Mensagens
                                    </h2>
                                    <button 
                                        onClick={handleAddStep}
                                        className="text-[10px] font-black bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 px-4 py-2 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 hover:border-primary hover:text-primary transition-all flex items-center gap-2"
                                    >
                                        <Icon name="add_circle" size={16} /> ADICIONAR PASSO
                                    </button>
                                </div>

                                {steps.length === 0 ? (
                                    <div className="bg-white/50 dark:bg-gray-800/30 border-2 border-dashed border-gray-200 dark:border-gray-700 rounded-3xl p-10 text-center opacity-40">
                                        <Icon name="auto_awesome" size={32} />
                                        <p className="text-xs font-bold mt-2">Clique em "Adicionar Passo" para começar o fluxo.</p>
                                    </div>
                                ) : (
                                    <div className="flex flex-col gap-4 pb-20">
                                        {steps.map((step, idx) => (
                                            <div key={step.id} className="group flex flex-col bg-white dark:bg-[#1e293b] rounded-3xl border border-gray-200 dark:border-gray-700 shadow-sm overflow-hidden animate-fade-in-up">
                                                <div className="bg-gray-50/50 dark:bg-gray-800/50 px-6 py-3 border-b border-gray-100 dark:border-gray-700/50 flex items-center justify-between">
                                                    <div className="flex items-center gap-3">
                                                        <span className="w-6 h-6 bg-gray-900 dark:bg-gray-700 text-white text-[10px] font-black rounded-full flex items-center justify-center">
                                                            {idx + 1}
                                                        </span>
                                                        <span className="text-[10px] font-black uppercase tracking-widest text-gray-500">MENSAGEM</span>
                                                    </div>
                                                    
                                                    <div className="flex items-center gap-4">
                                                        {/* RANDOM DELAY TOGGLE */}
                                                        <div className="flex items-center gap-2 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl px-3 py-1.5 shadow-inner">
                                                            <button 
                                                                onClick={() => {
                                                                    const newSteps = [...steps];
                                                                    newSteps[idx].is_random_delay = newSteps[idx].is_random_delay ? 0 : 1;
                                                                    setSteps(newSteps);
                                                                }}
                                                                className={`text-[10px] font-black px-2 py-0.5 rounded-md transition-colors ${step.is_random_delay ? 'bg-primary text-white' : 'bg-gray-100 dark:bg-gray-800 text-gray-400'}`}
                                                            >
                                                                RANDOM
                                                            </button>
                                                            {step.is_random_delay ? (
                                                                <div className="flex items-center gap-1">
                                                                    <input 
                                                                        type="number"
                                                                        value={step.delay_min || 10}
                                                                        onChange={(e) => {
                                                                            const newSteps = [...steps];
                                                                            newSteps[idx].delay_min = parseInt(e.target.value);
                                                                            setSteps(newSteps);
                                                                        }}
                                                                        className="bg-transparent border-0 text-xs font-black w-8 outline-none text-primary text-center"
                                                                        placeholder="Min"
                                                                    />
                                                                    <span className="text-[8px]">-</span>
                                                                    <input 
                                                                        type="number"
                                                                        value={step.delay_max || 30}
                                                                        onChange={(e) => {
                                                                            const newSteps = [...steps];
                                                                            newSteps[idx].delay_max = parseInt(e.target.value);
                                                                            setSteps(newSteps);
                                                                        }}
                                                                        className="bg-transparent border-0 text-xs font-black w-8 outline-none text-primary text-center"
                                                                        placeholder="Max"
                                                                    />
                                                                </div>
                                                            ) : (
                                                                <input 
                                                                    type="number"
                                                                    value={step.delay_seconds}
                                                                    onChange={(e) => {
                                                                        const newSteps = [...steps];
                                                                        newSteps[idx].delay_seconds = parseInt(e.target.value);
                                                                        setSteps(newSteps);
                                                                    }}
                                                                    className="bg-transparent border-0 text-xs font-black w-14 outline-none text-primary"
                                                                />
                                                            )}
                                                            <span className="text-[10px] font-bold text-gray-400 uppercase tracking-tighter">SEG</span>
                                                        </div>

                                                        {/* MEDIA TYPE SELECTOR */}
                                                        <select
                                                            value={step.message_type}
                                                            onChange={(e) => {
                                                                const newSteps = [...steps];
                                                                newSteps[idx].message_type = e.target.value as any;
                                                                setSteps(newSteps);
                                                            }}
                                                            className="bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl px-2 py-1.5 text-xs font-black outline-none text-gray-600 dark:text-gray-300 shadow-inner"
                                                        >
                                                            <option value="text">TEXTO</option>
                                                            <option value="audio">🎙️ ÁUDIO (PTT)</option>
                                                            <option value="image">🖼️ IMAGEM</option>
                                                            <option value="video">🎥 VÍDEO</option>
                                                        </select>

                                                        <button 
                                                            onClick={() => handleRemoveStep(idx)}
                                                            className="text-gray-300 hover:text-red-500 transition-colors"
                                                        >
                                                            <Icon name="delete" size={18} />
                                                        </button>
                                                    </div>
                                                </div>
                                                <div className="p-6">
                                                    <textarea 
                                                        value={step.message_content}
                                                        onChange={(e) => {
                                                            const newSteps = [...steps];
                                                            newSteps[idx].message_content = e.target.value;
                                                            setSteps(newSteps);
                                                        }}
                                                        placeholder="O que o robô deve dizer neste passo?"
                                                        className="w-full bg-transparent border-0 text-sm font-medium leading-relaxed resize-none focus:ring-0 outline-none dark:text-gray-200 min-h-[80px]"
                                                    />
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* FLOATING SAVE ACTION */}
                            <div className="fixed bottom-10 right-10 z-20">
                                <button 
                                    onClick={handleSaveSteps}
                                    disabled={isSaving}
                                    className="bg-gray-900 dark:bg-white dark:text-gray-900 text-white px-8 py-4 rounded-3xl font-black text-sm shadow-2xl flex items-center gap-3 hover:scale-105 active:scale-95 transition-all"
                                >
                                    {isSaving ? <Icon name="sync" className="animate-spin" /> : <Icon name="task_alt" />}
                                    SALVAR ALTERAÇÕES
                                </button>
                            </div>

                        </div>
                    ) : (
                        <div className="flex-1 flex flex-col items-center justify-center opacity-40">
                            <div className="w-20 h-20 bg-gray-200 dark:bg-gray-800 rounded-full flex items-center justify-center mb-4">
                                <Icon name="center_focus_strong" size={40} />
                            </div>
                            <h2 className="text-xl font-black uppercase tracking-widest">Nenhum Funil Selecionado</h2>
                            <p className="text-sm font-bold mt-2">Escolha um funil ao lado ou crie um novo para começar.</p>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};
