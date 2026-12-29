import React, { useState, useEffect } from 'react';
import { authFetch, getApiUrl } from '../../services/api';
import { Icon } from '../ui/Icon';
import { useToast } from '../../contexts/ToastContext';
import { useSocket } from '../../hooks/useSocket';

// Types
interface Appointment {
    id: string;
    customer_name: string;
    customer_phone: string;
    customer_cpf?: string;
    address?: string;
    service_name: string;
    start_time: number;
    end_time: number;
    status: 'confirmed' | 'cancelled';
    notes: string;
    chat_id?: string;
}

interface AvailabilityRule {
    id?: string;
    day_of_week: number;
    start_time: string;
    end_time: string;
    is_active: number;
}

export const CalendarManager: React.FC = () => {
    const { showToast } = useToast();

    // 1. All State Declarations First
    const [appointments, setAppointments] = useState<Appointment[]>([]);
    const [rules, setRules] = useState<AvailabilityRule[]>([]);
    const [loading, setLoading] = useState(true);
    const [viewDate, setViewDate] = useState(new Date());
    const [currentTime, setCurrentTime] = useState(new Date());
    const [sessions, setSessions] = useState<any[]>([]);
    const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
    const [mounted, setMounted] = useState(false);
    const [showHistory, setShowHistory] = useState(false);

    // Modals
    const [isApptModalOpen, setIsApptModalOpen] = useState(false);
    const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
    const [selectedAppointment, setSelectedAppointment] = useState<Appointment | null>(null);
    const [isEditing, setIsEditing] = useState(false);
    const [editForm, setEditForm] = useState<Appointment | null>(null);

    // Forms
    const [apptForm, setApptForm] = useState({
        customer_name: '',
        customer_phone: '',
        customer_cpf: '',
        address: '',
        service_name: '',
        date: new Date().toISOString().split('T')[0],
        time: '09:00',
        duration: 60, // minutes
        chat_id: '',
        notes: ''
    });

    const daysOfWeek = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

    // 2. Helper Functions (Defined before Effects)
    const handleDeleteAppointment = async (id: string) => {
        if (!confirm('Deseja excluir permanentemente este agendamento? Esta ação não pode ser desfeita.')) return;
        try {
            const res = await authFetch(getApiUrl(`/api/appointments/${id}`), { method: 'DELETE' });
            if (res.ok) {
                setAppointments(prev => prev.filter(a => a.id !== id));
                setSelectedAppointment(null);
            }
        } catch (err) {
            console.error(err);
        }
    };

    const handleUpdateAppointment = async () => {
        if (!editForm) return;
        try {
            const res = await authFetch(getApiUrl(`/api/appointments/${editForm.id}`), {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(editForm)
            });
            if (res.ok) {
                const updated = await res.json();
                setAppointments(prev => prev.map(a => a.id === updated.id ? updated : a));
                setSelectedAppointment(updated);
                setIsEditing(false);
            }
        } catch (err) {
            console.error(err);
        }
    };

    const fetchSessions = async () => {
        try {
            const res = await authFetch(getApiUrl('/api/sessions'));
            const data = await res.json();
            if (sessions.length === 0) {
                setSessions(data);
                if (data.length > 0 && !activeSessionId) setActiveSessionId(data[0].id);
            }
        } catch (err) {
            console.error(err);
        }
    };

    const fetchData = async () => {
        if (!activeSessionId) return;
        setLoading(true);
        try {
            const res = await authFetch(getApiUrl('/api/scheduling/appointments'), {
                headers: { 'x-session-id': activeSessionId }
            });
            const data = await res.json();
            if (Array.isArray(data)) {
                setAppointments(data);
            } else {
                console.error('Dados de agendamento inválidos:', data);
                setAppointments([]);
            }
        } catch (err) {
            console.error(err);
            showToast('Erro ao carregar agendamentos', 'error');
            setAppointments([]); // Reset on error
        } finally {
            setLoading(false);
        }
    };

    const fetchRules = async () => {
        if (!activeSessionId) return;
        try {
            const res = await authFetch(getApiUrl('/api/scheduling/availability'), {
                headers: { 'x-session-id': activeSessionId }
            });
            const data = await res.json();
            if (Array.isArray(data) && data.length > 0) {
                setRules(data);
            } else {
                setRules([
                    { day_of_week: 1, start_time: '09:00', end_time: '18:00', is_active: 1 },
                    { day_of_week: 2, start_time: '09:00', end_time: '18:00', is_active: 1 },
                    { day_of_week: 3, start_time: '09:00', end_time: '18:00', is_active: 1 },
                    { day_of_week: 4, start_time: '09:00', end_time: '18:00', is_active: 1 },
                    { day_of_week: 5, start_time: '09:00', end_time: '18:00', is_active: 1 },
                ]);
            }
        } catch (err) {
            console.error(err);
        }
    };

    // 3. Effects
    useEffect(() => {
        const timer = setInterval(() => setCurrentTime(new Date()), 60000);
        return () => clearInterval(timer);
    }, []);

    useEffect(() => {
        setMounted(true);
        // Initial Fetch
        fetchSessions();
    }, []);

    useSocket({
        events: {
            sessions: (data: any[]) => {
                setSessions(data);
                if (data.length > 0 && !activeSessionId) {
                    setActiveSessionId(data[0].id);
                }
            },
            sessionDeleted: (sessionId: string) => {
                setSessions(prev => prev.filter(s => s.id !== sessionId));
                if (activeSessionId === sessionId) setActiveSessionId(null);
            }
        }
    });

    useEffect(() => {
        if (activeSessionId) {
            fetchData();
            fetchRules();
        }
    }, [activeSessionId, viewDate]);

    const handleCreateAppointment = async () => {
        if (!activeSessionId) return;

        const startDateTime = new Date(`${apptForm.date}T${apptForm.time}`);
        const endDateTime = new Date(startDateTime.getTime() + apptForm.duration * 60000);

        try {
            const res = await authFetch(getApiUrl('/api/scheduling/appointments'), {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-session-id': activeSessionId
                },
                body: JSON.stringify({
                    customer_name: apptForm.customer_name,
                    customer_phone: apptForm.customer_phone,
                    customer_cpf: apptForm.customer_cpf,
                    address: apptForm.address,
                    service_name: apptForm.service_name,
                    start_time: startDateTime.getTime(),
                    end_time: endDateTime.getTime(),
                    chat_id: apptForm.chat_id || 'manual',
                    notes: apptForm.notes
                })
            });

            if (res.ok) {
                showToast('Agendamento criado com sucesso!', 'success');
                setIsApptModalOpen(false);
                fetchData();
            } else {
                const err = await res.json();
                showToast(`Erro: ${err.error}`, 'error');
            }
        } catch (e) {
            showToast('Erro ao criar agendamento', 'error');
        }
    };

    const handleCancelAppointment = async (id: string) => {
        if (!confirm('Deseja realmente cancelar este agendamento?')) return;
        try {
            const res = await authFetch(getApiUrl(`/api/scheduling/appointments/${id}`), {
                method: 'DELETE',
                headers: { 'x-session-id': activeSessionId || '' }
            });
            if (res.ok) {
                showToast('Agendamento cancelado!', 'success');
                setSelectedAppointment(null);
                fetchData();
            } else {
                showToast('Erro ao cancelar agendamento', 'error');
            }
        } catch (e) {
            showToast('Erro na requisição', 'error');
        }
    };

    const handleSaveRules = async () => {
        if (!activeSessionId) return;
        try {
            await authFetch(getApiUrl('/api/scheduling/availability'), {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-session-id': activeSessionId
                },
                body: JSON.stringify({ rules })
            });
            showToast('Regras de disponibilidade salvas!', 'success');
            setIsConfigModalOpen(false);
        } catch (e) {
            showToast('Erro ao salvar regras', 'error');
        }
    };

    const toggleRuleActive = (index: number) => {
        const newRules = [...rules];
        newRules[index].is_active = newRules[index].is_active ? 0 : 1;
        setRules(newRules);
    };

    const updateRule = (index: number, field: keyof AvailabilityRule, value: any) => {
        const newRules = [...rules];
        newRules[index] = { ...newRules[index], [field]: value };
        setRules(newRules);
    };

    // Calculate current time line position
    const getCurrentTimePosition = () => {
        const now = currentTime;
        const hour = now.getHours();
        const minutes = now.getMinutes();
        if (hour < 8 || hour > 22) return null; // Out of view
        const minutesFromStart = (hour - 8) * 60 + minutes;
        const totalMinutes = (22 - 8) * 60; // 14 hours
        return (minutesFromStart / totalMinutes) * 100;
    };

    if (!mounted) return null; // Hydration fix

    if (sessions.length === 0) return <div className="p-8 text-center text-gray-500">Nenhuma conexão ativa. Conecte um WhatsApp primeiro.</div>;
    if (!activeSessionId) return <div className="p-8 text-center text-gray-500">Selecione uma conexão para ver a agenda.</div>;



    const filteredAppointments = appointments.filter(app => {
        const appDate = new Date(app.start_time);
        return appDate.getTime() > currentTime.getTime();
    }).sort((a, b) => a.start_time - b.start_time);

    const historyAppointments = appointments.filter(app => {
        const appDate = new Date(app.start_time);
        return appDate.getTime() <= currentTime.getTime();
    }).sort((a, b) => b.start_time - a.start_time);

    const activeList = showHistory ? historyAppointments : filteredAppointments;

    return (
        <div className="flex h-full flex-col bg-[#f8fafc] dark:bg-[#0b1120] -m-4 sm:-m-6">
            {/* HEADER */}
            <div className="flex items-center justify-between px-8 py-5 bg-white/80 dark:bg-[#1e293b]/80 backdrop-blur-md border-b border-gray-200 dark:border-gray-800 sticky top-0 z-10 transition-all duration-300">
                <div className="flex items-center gap-4">
                    <div className="bg-indigo-100 dark:bg-indigo-900/30 p-3 rounded-2xl text-indigo-600 shadow-sm">
                        <Icon name="calendar_month" size={28} />
                    </div>
                    <div>
                        <h1 className="text-2xl font-bold text-gray-800 dark:text-white tracking-tight">Agenda Inteligente</h1>
                        <p className="text-sm text-gray-500 font-medium">Gerencie disponibilidade e marcações</p>
                    </div>
                </div>

                <div className="flex items-center gap-4">
                    <div className="relative group">
                        <select
                            value={activeSessionId}
                            onChange={e => setActiveSessionId(e.target.value)}
                            className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl px-4 py-2.5 text-sm font-medium focus:ring-2 focus:ring-indigo-500 outline-none appearance-none pr-10 cursor-pointer shadow-sm hover:border-indigo-300 transition-colors"
                        >
                            {sessions.map(s => <option key={s.id} value={s.id}>{s.name || s.id}</option>)}
                        </select>
                        <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-gray-400">
                            <Icon name="expand_more" size={18} />
                        </div>
                    </div>

                    <button
                        onClick={() => setIsApptModalOpen(true)}
                        className="flex items-center gap-2 px-5 py-2.5 bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 transition-all shadow-lg shadow-indigo-600/20 font-bold text-sm transform active:scale-95"
                    >
                        <Icon name="add" /> Novo Agendamento
                    </button>
                    <button
                        onClick={fetchData}
                        className="p-2.5 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-700 transition shadow-sm"
                        title="Atualizar Dados"
                    >
                        <Icon name="refresh" size={20} className={loading ? 'animate-spin' : ''} />
                    </button>
                    <button
                        onClick={() => setIsConfigModalOpen(true)}
                        className="p-2.5 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-700 transition shadow-sm"
                        title="Configurações"
                    >
                        <Icon name="settings" size={20} />
                    </button>
                </div>
            </div>

            {/* CONTENT */}
            <div className="p-8 overflow-y-auto flex-1 custom-scrollbar">
                <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
                    {/* Sidebar: Mini Calendar & Stats */}
                    <div className="space-y-6">
                        <div className="p-6 bg-white dark:bg-gray-800 rounded-3xl shadow-sm border border-gray-100 dark:border-gray-700">
                            {mounted ? <MiniCalendar selectedDate={viewDate} onSelectDate={setViewDate} /> : <div className="h-64 animate-pulse bg-gray-100 dark:bg-gray-700/50 rounded-2xl"></div>}
                        </div>

                        <div className="p-6 bg-white dark:bg-gray-800 rounded-3xl shadow-sm border border-gray-100 dark:border-gray-700">
                            <div className="flex items-center justify-between mb-4">
                                <h3 className="font-bold text-gray-800 dark:text-white flex items-center gap-2 text-sm uppercase tracking-wider">
                                    <Icon name={showHistory ? "history" : "event"} size={18} className="text-indigo-500" />
                                    {showHistory ? "Histórico" : "Próximos"}
                                </h3>
                                <button
                                    onClick={() => setShowHistory(!showHistory)}
                                    className="text-xs font-bold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
                                >
                                    {showHistory ? "Ver Próximos" : "Ver Histórico"}
                                </button>
                            </div>

                            {activeList.length === 0 ? (
                                <div className="text-center py-6 opacity-50">
                                    <Icon name="event_busy" size={32} className="mx-auto mb-2" />
                                    <p className="text-sm">Sem agendamentos {showHistory ? "passados" : "futuros"}.</p>
                                </div>
                            ) : (
                                <ul className="space-y-3">
                                    {activeList.map(app => (
                                        <li
                                            key={app.id}
                                            onClick={() => setSelectedAppointment(app)}
                                            className={`text-sm p-4 rounded-2xl border-l-[3px] transition cursor-pointer group hover:scale-[1.02] active:scale-95
                                            ${showHistory
                                                    ? 'bg-gray-100 dark:bg-gray-800 text-gray-500 border-gray-400 opacity-70'
                                                    : 'bg-gray-50 dark:bg-gray-700/30 text-gray-700 dark:text-gray-300 border-indigo-500 hover:bg-white dark:hover:bg-gray-700'
                                                }
                                        `}>
                                            <div className="flex justify-between items-start mb-1">
                                                <div className="font-bold text-gray-900 dark:text-white group-hover:text-indigo-600 transition-colors">{app.customer_name}</div>
                                                <Icon name="chevron_right" size={14} className="text-gray-300 group-hover:text-indigo-400" />
                                            </div>
                                            <div className="text-xs text-gray-500 flex items-center gap-1.5">
                                                <Icon name="schedule" size={14} className="text-indigo-400" />
                                                {new Date(app.start_time).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    </div>

                    {/* Main Calendar Grid */}
                    <div className="lg:col-span-3 bg-white dark:bg-gray-800 rounded-3xl shadow-sm border border-gray-100 dark:border-gray-700 p-8 min-h-[600px] flex flex-col">
                        <div className="flex justify-between items-center mb-8">
                            <h2 className="text-2xl font-bold text-gray-800 dark:text-white capitalize flex items-center gap-2">
                                <span className="bg-indigo-50 dark:bg-indigo-900/40 text-indigo-600 px-3 py-1 rounded-lg text-lg">
                                    {viewDate.getDate()}
                                </span>
                                {viewDate.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}
                            </h2>
                            <div className="flex gap-2 bg-gray-100 dark:bg-gray-700/50 p-1 rounded-xl">
                                <button
                                    onClick={() => setViewDate(new Date(viewDate.setDate(viewDate.getDate() - 1)))}
                                    className="p-2 hover:bg-white dark:hover:bg-gray-600 rounded-lg text-gray-600 dark:text-gray-300 transition shadow-sm"
                                >
                                    <Icon name="chevron_left" />
                                </button>
                                <button
                                    onClick={() => setViewDate(new Date())}
                                    className="px-4 py-2 hover:bg-white dark:hover:bg-gray-600 rounded-lg text-sm font-bold text-gray-700 dark:text-gray-200 transition shadow-sm"
                                >
                                    Hoje
                                </button>
                                <button
                                    onClick={() => setViewDate(new Date(viewDate.setDate(viewDate.getDate() + 1)))}
                                    className="p-2 hover:bg-white dark:hover:bg-gray-600 rounded-lg text-gray-600 dark:text-gray-300 transition shadow-sm"
                                >
                                    <Icon name="chevron_right" />
                                </button>
                            </div>
                        </div>

                        {/* Week View Grid */}
                        <div className="flex-1 relative border rounded-2xl border-gray-100 dark:border-gray-700 overflow-hidden bg-gray-50/50 dark:bg-gray-900/50">
                            {/* Current Time Line */}
                            {viewDate.toDateString() === currentTime.toDateString() && getCurrentTimePosition() !== null && (
                                <div
                                    className="absolute left-0 right-0 border-t-2 border-red-500 z-10 pointer-events-none flex items-center"
                                    style={{ top: `${getCurrentTimePosition()}%` }} // Header offset approx
                                >
                                    <div className="w-2 h-2 rounded-full bg-red-500 -ml-1"></div>
                                    <span className="text-[10px] font-bold text-red-500 bg-white dark:bg-gray-800 px-1 rounded ml-1 -mt-4 shadow-sm">
                                        {currentTime.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                                    </span>
                                </div>
                            )}

                            <div className="grid grid-cols-8 h-full">
                                {/* Time Column */}
                                <div className="border-r border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
                                    <div className="h-10 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/50"></div>
                                    {Array.from({ length: 14 }).map((_, i) => (
                                        <div key={i} className="h-20 border-b border-gray-100 dark:border-gray-700/50 text-xs text-center text-gray-400 py-2 font-medium">
                                            {(i + 8).toString().padStart(2, '0')}:00
                                        </div>
                                    ))}
                                </div>

                                {daysOfWeek.map((day, dIdx) => {
                                    const startOfWeek = new Date(viewDate);
                                    startOfWeek.setDate(viewDate.getDate() - viewDate.getDay());
                                    const columnDate = new Date(startOfWeek);
                                    columnDate.setDate(startOfWeek.getDate() + dIdx);

                                    const isToday = columnDate.toDateString() === new Date().toDateString();
                                    const isSelectedDay = columnDate.toDateString() === viewDate.toDateString();

                                    return (
                                        <div key={dIdx} className={`border-r border-gray-200 dark:border-gray-700 relative ${isToday ? 'bg-indigo-50/10 dark:bg-indigo-900/5' : 'bg-white dark:bg-gray-800'}`}>
                                            {/* Header */}
                                            <div
                                                onClick={() => setViewDate(columnDate)}
                                                className={`h-10 border-b border-gray-200 dark:border-gray-700 flex flex-col items-center justify-center cursor-pointer transition-colors
                                                ${isSelectedDay ? 'text-indigo-600 bg-indigo-50 dark:bg-indigo-900/20' : 'text-gray-400 bg-gray-50 dark:bg-gray-900/50 hover:bg-gray-100 dark:hover:bg-gray-800'}
                                            `}>
                                                <span className="text-[10px] font-black uppercase tracking-widest">{day}</span>
                                                <span className="text-[10px] opacity-70">{columnDate.getDate()}</span>
                                            </div>

                                            {/* Slots */}
                                            <div className="relative h-[1120px]"> {/* 14 hours * 80px */}
                                                {Array.from({ length: 14 }).map((_, i) => (
                                                    <div
                                                        key={i}
                                                        className="h-20 border-b border-gray-100 dark:border-gray-700/30 group cursor-pointer hover:bg-indigo-50/30 dark:hover:bg-indigo-900/10 transition-colors"
                                                        onClick={() => {
                                                            setApptForm({ ...apptForm, date: viewDate.toISOString().split('T')[0], time: `${(i + 8).toString().padStart(2, '0')}:00` });
                                                            setIsApptModalOpen(true);
                                                        }}
                                                    />
                                                ))}

                                                {/* Render Appointments for this day */}
                                                {appointments
                                                    .filter(app => {
                                                        const appDate = new Date(app.start_time);
                                                        return appDate.toDateString() === columnDate.toDateString();
                                                    })
                                                    .map(app => {
                                                        const start = new Date(app.start_time);
                                                        const end = new Date(app.end_time);
                                                        const startMinutes = (start.getHours() - 8) * 60 + start.getMinutes();
                                                        const duration = (end.getTime() - start.getTime()) / 60000;

                                                        // 80px per hour means 1.33px per minute
                                                        const top = (startMinutes * 80) / 60;
                                                        const height = (duration * 80) / 60;

                                                        return (
                                                            <div
                                                                key={app.id}
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    setSelectedAppointment(app);
                                                                }}
                                                                className="absolute left-1 right-1 rounded-xl p-2 text-xs font-bold overflow-hidden cursor-pointer shadow-md hover:scale-[1.02] transition-all z-20 border"
                                                                style={{
                                                                    top: `${top}px`,
                                                                    height: `${height}px`,
                                                                    backgroundColor: app.status === 'confirmed' ? 'rgba(79, 70, 229, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                                                                    borderColor: app.status === 'confirmed' ? '#4f46e5' : '#ef4444',
                                                                    color: app.status === 'confirmed' ? '#4f46e5' : '#ef4444'
                                                                }}
                                                            >
                                                                <div className="flex items-center gap-1 mb-0.5">
                                                                    <Icon name="person" size={12} />
                                                                    <span className="truncate">{app.customer_name}</span>
                                                                </div>
                                                                <div className="flex items-center gap-1 opacity-80">
                                                                    <Icon name="medical_services" size={10} />
                                                                    <span className="truncate font-medium">{app.service_name || 'Sem título'}</span>
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* NEW APPOINTMENT MODAL - No Changes Needed visually, but kept for context */}
            {isApptModalOpen && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-fade-in">
                    <div className="bg-white dark:bg-[#1e293b] rounded-2xl shadow-2xl w-full max-w-md p-6">
                        <h2 className="text-xl font-bold mb-4 dark:text-white">Novo Agendamento</h2>

                        <div className="space-y-4">
                            <div>
                                <label className="text-xs font-bold text-gray-500 uppercase">Cliente</label>
                                <input
                                    className="w-full p-2 bg-gray-50 dark:bg-gray-900 border rounded-lg dark:border-gray-700 outline-none focus:ring-2 focus:ring-indigo-500"
                                    value={apptForm.customer_name}
                                    onChange={e => setApptForm({ ...apptForm, customer_name: e.target.value })}
                                    placeholder="Nome do Cliente"
                                />
                            </div>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                <div>
                                    <label className="text-xs font-bold text-gray-500 uppercase">CPF (Opcional)</label>
                                    <input
                                        className="w-full p-2 bg-gray-50 dark:bg-gray-900 border rounded-lg dark:border-gray-700 outline-none focus:ring-2 focus:ring-indigo-500"
                                        value={apptForm.customer_cpf}
                                        onChange={e => setApptForm({ ...apptForm, customer_cpf: e.target.value })}
                                        placeholder="000.000.000-00"
                                    />
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-gray-500 uppercase">Whatsapp/Tel</label>
                                    <input
                                        className="w-full p-2 bg-gray-50 dark:bg-gray-900 border rounded-lg dark:border-gray-700 outline-none focus:ring-2 focus:ring-indigo-500"
                                        value={apptForm.customer_phone}
                                        onChange={e => setApptForm({ ...apptForm, customer_phone: e.target.value })}
                                        placeholder="5511999999999"
                                    />
                                </div>
                            </div>
                            <div>
                                <label className="text-xs font-bold text-gray-500 uppercase">Endereço Completo</label>
                                <input
                                    className="w-full p-2 bg-gray-50 dark:bg-gray-900 border rounded-lg dark:border-gray-700 outline-none focus:ring-2 focus:ring-indigo-500"
                                    value={apptForm.address}
                                    onChange={e => setApptForm({ ...apptForm, address: e.target.value })}
                                    placeholder="Rua, Número, Bairro, Cidade - UF"
                                />
                            </div>
                            <div>
                                <label className="text-xs font-bold text-gray-500 uppercase">Serviço/Motivo</label>
                                <input
                                    className="w-full p-2 bg-gray-50 dark:bg-gray-900 border rounded-lg dark:border-gray-700 outline-none focus:ring-2 focus:ring-indigo-500"
                                    value={apptForm.service_name}
                                    onChange={e => setApptForm({ ...apptForm, service_name: e.target.value })}
                                    placeholder="Ex: Consulta Inicial"
                                />
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="text-xs font-bold text-gray-500 uppercase">Data</label>
                                    <input
                                        type="date"
                                        className="w-full p-2 bg-gray-50 dark:bg-gray-900 border rounded-lg dark:border-gray-700 outline-none focus:ring-2 focus:ring-indigo-500"
                                        value={apptForm.date}
                                        onChange={e => setApptForm({ ...apptForm, date: e.target.value })}
                                    />
                                </div>
                                <div>
                                    <label className="text-xs font-bold text-gray-500 uppercase">Hora</label>
                                    <input
                                        type="time"
                                        className="w-full p-2 bg-gray-50 dark:bg-gray-900 border rounded-lg dark:border-gray-700 outline-none focus:ring-2 focus:ring-indigo-500"
                                        value={apptForm.time}
                                        onChange={e => setApptForm({ ...apptForm, time: e.target.value })}
                                    />
                                </div>
                            </div>
                            <div>
                                <label className="text-xs font-bold text-gray-500 uppercase">Duração (min)</label>
                                <input
                                    type="number"
                                    className="w-full p-2 bg-gray-50 dark:bg-gray-900 border rounded-lg dark:border-gray-700 outline-none focus:ring-2 focus:ring-indigo-500"
                                    value={apptForm.duration}
                                    onChange={e => setApptForm({ ...apptForm, duration: parseInt(e.target.value) })}
                                />
                            </div>
                            <div>
                                <label className="text-xs font-bold text-gray-500 uppercase">Notas</label>
                                <textarea
                                    className="w-full p-2 bg-gray-50 dark:bg-gray-900 border rounded-lg dark:border-gray-700 outline-none focus:ring-2 focus:ring-indigo-500 h-20 resize-none"
                                    value={apptForm.notes}
                                    onChange={e => setApptForm({ ...apptForm, notes: e.target.value })}
                                />
                            </div>
                        </div>

                        <div className="flex justify-end gap-2 mt-6">
                            <button onClick={() => setIsApptModalOpen(false)} className="px-4 py-2 text-gray-500 hover:bg-gray-100 rounded-lg">Cancelar</button>
                            <button onClick={handleCreateAppointment} className="px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 font-bold">Salvar</button>
                        </div>
                    </div>
                </div>
            )}

            {/* CONFIG MODAL */}
            {isConfigModalOpen && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-fade-in">
                    <div className="bg-white dark:bg-[#1e293b] rounded-2xl shadow-2xl w-full max-w-2xl p-6">
                        <h2 className="text-xl font-bold mb-4 dark:text-white flex items-center gap-2">
                            <Icon name="settings" /> Configurar Disponibilidade
                        </h2>
                        <p className="text-sm text-gray-500 mb-6">Defina os dias e horários que o bot pode oferecer para agendamento.</p>

                        <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-2 custom-scrollbar">
                            {rules.slice(0, 7).map((rule, idx) => ( // Show first 7 (Mon-Sun) usually
                                <div key={idx} className="flex items-center gap-4 p-3 bg-gray-50 dark:bg-gray-700/30 rounded-lg border border-gray-100 dark:border-gray-700">
                                    <div className="w-24 font-bold text-gray-700 dark:text-gray-300">
                                        {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'][rule.day_of_week] || rule.day_of_week}
                                    </div>

                                    <label className="relative inline-flex items-center cursor-pointer">
                                        <input type="checkbox" className="sr-only peer" checked={!!rule.is_active} onChange={() => toggleRuleActive(idx)} />
                                        <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-indigo-300 dark:peer-focus:ring-indigo-800 rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-gray-600 peer-checked:bg-indigo-600"></div>
                                    </label>

                                    <div className={`flex items-center gap-2 flex-1 transition-opacity ${!rule.is_active ? 'opacity-30 pointer-events-none' : ''}`}>
                                        <input
                                            type="time"
                                            className="p-1 rounded border dark:bg-gray-800 dark:border-gray-600 text-sm"
                                            value={rule.start_time}
                                            onChange={e => updateRule(idx, 'start_time', e.target.value)}
                                        />
                                        <span>até</span>
                                        <input
                                            type="time"
                                            className="p-1 rounded border dark:bg-gray-800 dark:border-gray-600 text-sm"
                                            value={rule.end_time}
                                            onChange={e => updateRule(idx, 'end_time', e.target.value)}
                                        />
                                    </div>
                                </div>
                            ))}
                        </div>

                        <div className="flex justify-end gap-2 mt-6 border-t border-gray-100 dark:border-gray-700 pt-4">
                            <button onClick={() => setIsConfigModalOpen(false)} className="px-4 py-2 text-gray-500 hover:bg-gray-100 rounded-lg">Cancelar</button>
                            <button onClick={handleSaveRules} className="px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 font-bold">Salvar Configurações</button>
                        </div>
                    </div>
                </div>
            )}
            {/* DETAILS MODAL */}
            {selectedAppointment && (
                <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/60 backdrop-blur-md p-4 animate-fade-in" onClick={() => setSelectedAppointment(null)}>
                    <div
                        className="bg-white dark:bg-[#0f172a] rounded-[2.5rem] shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col md:flex-row animate-scale-in border border-white/10"
                        onClick={e => e.stopPropagation()}
                    >
                        {/* Left Side: Avatar & Status */}
                        <div className="w-full md:w-1/3 bg-gradient-to-br from-indigo-600 to-indigo-800 p-8 flex flex-col items-center justify-center text-white relative">
                            <div className="absolute top-4 left-4 inline-flex items-center gap-1.5 px-3 py-1 bg-white/20 backdrop-blur-md rounded-full text-[10px] font-black uppercase tracking-tighter">
                                <div className={`w-1.5 h-1.5 rounded-full ${selectedAppointment.status === 'confirmed' ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                                {selectedAppointment.status === 'confirmed' ? 'Confirmado' : 'Cancelado'}
                            </div>

                            <div className="w-24 h-24 bg-white/20 backdrop-blur-xl rounded-[2rem] flex items-center justify-center mb-4 shadow-xl border border-white/30 rotate-3">
                                <Icon name="person" size={48} className="text-white" />
                            </div>

                            <div className="text-center">
                                <h3 className="text-xl font-black leading-tight mb-1">{selectedAppointment.customer_name}</h3>
                                <p className="text-indigo-200 text-xs font-medium tracking-wide">ID: {selectedAppointment.id.slice(0, 8).toUpperCase()}</p>
                            </div>

                            <button
                                onClick={() => setSelectedAppointment(null)}
                                className="absolute top-4 right-4 p-2 hover:bg-white/10 rounded-full transition md:hidden"
                            >
                                <Icon name="close" />
                            </button>
                        </div>

                        {/* Right Side: Details */}
                        <div className="flex-1 p-8 md:p-10 relative">
                            <button
                                onClick={() => setSelectedAppointment(null)}
                                className="absolute top-6 right-6 p-2 text-gray-400 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-white/5 rounded-full transition hidden md:flex"
                            >
                                <Icon name="close" size={20} />
                            </button>

                            <div className="mb-8">
                                <div className="inline-flex items-center gap-2 text-indigo-600 dark:text-indigo-400 font-black text-xs uppercase tracking-widest mb-2">
                                    <Icon name="medical_information" size={16} />
                                    <span>Detalhes da Consulta</span>
                                </div>
                                <h4 className="text-gray-400 dark:text-gray-500 text-[11px] font-medium leading-relaxed">Informações completas do agendamento realizado via canais oficiais.</h4>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
                                {/* Paciente */}
                                <div className="space-y-1">
                                    <div className="flex items-center gap-2 text-gray-400 dark:text-gray-500 font-bold text-[10px] uppercase tracking-wider">
                                        <Icon name="person" size={14} /> Paciente
                                    </div>
                                    <div className="text-sm font-bold text-gray-900 dark:text-white">
                                        {isEditing ? (
                                            <input
                                                className="w-full p-2 bg-gray-50 dark:bg-gray-900 border rounded-lg dark:border-gray-700 outline-none focus:ring-2 focus:ring-indigo-500 mt-1"
                                                value={editForm?.customer_name}
                                                onChange={e => setEditForm(prev => prev ? { ...prev, customer_name: e.target.value } : null)}
                                            />
                                        ) : selectedAppointment.customer_name}
                                    </div>
                                    <div className="text-[11px] text-gray-500">
                                        {isEditing ? (
                                            <input
                                                className="w-full p-2 bg-gray-50 dark:bg-gray-900 border rounded-lg dark:border-gray-700 outline-none focus:ring-2 focus:ring-indigo-500 mt-1"
                                                value={editForm?.customer_phone}
                                                onChange={e => setEditForm(prev => prev ? { ...prev, customer_phone: e.target.value } : null)}
                                            />
                                        ) : selectedAppointment.customer_phone}
                                    </div>
                                    {selectedAppointment.customer_cpf && !isEditing && (
                                        <div className="text-[11px] text-gray-500 font-mono">CPF: {selectedAppointment.customer_cpf}</div>
                                    )}
                                    {isEditing && (
                                        <div className="mt-2">
                                            <div className="flex items-center gap-2 text-gray-400 dark:text-gray-500 font-bold text-[10px] uppercase tracking-wider">
                                                CPF
                                            </div>
                                            <input
                                                className="w-full p-2 bg-gray-50 dark:bg-gray-900 border rounded-lg dark:border-gray-700 outline-none focus:ring-2 focus:ring-indigo-500 mt-1"
                                                value={editForm?.customer_cpf || ''}
                                                onChange={e => setEditForm(prev => prev ? { ...prev, customer_cpf: e.target.value } : null)}
                                                placeholder="000.000.000-00"
                                            />
                                        </div>
                                    )}
                                </div>

                                {/* Data e Hora */}
                                <div className="space-y-1">
                                    <div className="flex items-center gap-2 text-gray-400 dark:text-gray-500 font-bold text-[10px] uppercase tracking-wider">
                                        <Icon name="event" size={14} /> Data e Hora
                                    </div>
                                    <div className="text-sm font-bold text-gray-900 dark:text-white capitalize">
                                        {isEditing ? (
                                            <div className="flex gap-2 mt-1">
                                                <input
                                                    type="datetime-local"
                                                    className="w-full p-2 bg-gray-50 dark:bg-gray-900 border rounded-lg dark:border-gray-700 outline-none focus:ring-2 focus:ring-indigo-500"
                                                    value={new Date(editForm?.start_time || 0).toISOString().slice(0, 16)}
                                                    onChange={e => setEditForm(prev => prev ? { ...prev, start_time: new Date(e.target.value).getTime(), end_time: new Date(e.target.value).getTime() + 60 * 60000 } : null)}
                                                />
                                            </div>
                                        ) : (
                                            <>
                                                {new Date(selectedAppointment.start_time).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })} • {new Date(selectedAppointment.start_time).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                                            </>
                                        )}
                                    </div>
                                    <div className="text-[11px] text-gray-500">Horário de Brasília</div>
                                </div>

                                {/* Procedimento */}
                                <div className="space-y-1">
                                    <div className="flex items-center gap-2 text-gray-400 dark:text-gray-500 font-bold text-[10px] uppercase tracking-wider">
                                        <Icon name="stethoscope" size={14} /> Procedimento
                                    </div>
                                    <div className="text-sm font-black text-indigo-600 dark:text-indigo-400">
                                        {isEditing ? (
                                            <input
                                                className="w-full p-2 bg-gray-50 dark:bg-gray-900 border rounded-lg dark:border-gray-700 outline-none focus:ring-2 focus:ring-indigo-500 mt-1"
                                                value={editForm?.service_name}
                                                onChange={e => setEditForm(prev => prev ? { ...prev, service_name: e.target.value } : null)}
                                            />
                                        ) : selectedAppointment.service_name}
                                    </div>
                                </div>

                                {((selectedAppointment.address && !isEditing) || isEditing) && (
                                    <div className="space-y-1 col-span-full">
                                        <div className="flex items-center gap-2 text-gray-400 dark:text-gray-500 font-bold text-[10px] uppercase tracking-wider">
                                            <Icon name="location_on" size={14} /> Endereço Completo
                                        </div>
                                        <div className="text-[11px] text-gray-600 dark:text-gray-400 leading-normal">
                                            {isEditing ? (
                                                <input
                                                    className="w-full p-2 bg-gray-50 dark:bg-gray-900 border rounded-lg dark:border-gray-700 outline-none focus:ring-2 focus:ring-indigo-500 mt-1 font-sans"
                                                    value={editForm?.address || ''}
                                                    onChange={e => setEditForm(prev => prev ? { ...prev, address: e.target.value } : null)}
                                                    placeholder="Endereço Completo"
                                                />
                                            ) : selectedAppointment.address}
                                        </div>
                                    </div>
                                )}

                                {/* Notas */}
                                <div className="space-y-2 col-span-full bg-gray-50 dark:bg-white/5 p-4 rounded-2xl border border-gray-100 dark:border-white/5">
                                    <div className="flex items-center gap-2 text-gray-400 dark:text-gray-500 font-bold text-[10px] uppercase tracking-wider">
                                        <Icon name="chat" size={14} /> Histórico / Notas
                                    </div>
                                    <p className="text-[11px] text-gray-600 dark:text-gray-400 leading-relaxed italic">
                                        {isEditing ? (
                                            <textarea
                                                className="w-full p-2 bg-gray-50 dark:bg-gray-900 border rounded-lg dark:border-gray-700 outline-none focus:ring-2 focus:ring-indigo-500 mt-1 h-20 resize-none not-italic"
                                                value={editForm?.notes || ''}
                                                onChange={e => setEditForm(prev => prev ? { ...prev, notes: e.target.value } : null)}
                                            />
                                        ) : `"${selectedAppointment.notes || 'Sem observações adicionais.'}"`}
                                    </p>
                                </div>
                            </div>

                            <div className="flex items-center gap-3">
                                {isEditing ? (
                                    <>
                                        <button
                                            onClick={handleUpdateAppointment}
                                            className="flex-1 flex items-center justify-center gap-2 h-12 bg-indigo-600 hover:bg-indigo-700 text-white rounded-2xl text-sm font-bold transition-all shadow-lg shadow-indigo-500/20 active:scale-95"
                                        >
                                            <Icon name="save" size={18} /> Salvar Alterações
                                        </button>
                                        <button
                                            onClick={() => setIsEditing(false)}
                                            className="px-6 h-12 bg-gray-100 dark:bg-white/5 text-gray-500 rounded-2xl text-sm font-bold transition-all"
                                        >
                                            Cancelar
                                        </button>
                                    </>
                                ) : (
                                    <>
                                        <a
                                            href={`https://wa.me/${selectedAppointment.customer_phone.replace(/\D/g, '')}`}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="flex-1 flex items-center justify-center gap-2 h-12 bg-emerald-500 hover:bg-emerald-600 text-white rounded-2xl text-sm font-bold transition-all shadow-lg shadow-emerald-500/20 active:scale-95"
                                        >
                                            <Icon name="forum" size={18} /> Abrir WhatsApp
                                        </a>
                                        <button
                                            onClick={() => {
                                                setEditForm(selectedAppointment);
                                                setIsEditing(true);
                                            }}
                                            className="w-12 h-12 flex items-center justify-center bg-indigo-50 dark:bg-indigo-500/10 text-indigo-500 hover:bg-indigo-100 dark:hover:bg-indigo-500/20 rounded-2xl transition-all active:scale-95"
                                            title="Editar Agendamento"
                                        >
                                            <Icon name="edit" size={20} />
                                        </button>
                                        <button
                                            onClick={() => handleDeleteAppointment(selectedAppointment.id)}
                                            className="w-12 h-12 flex items-center justify-center bg-rose-50 dark:bg-rose-500/10 text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-500/20 rounded-2xl transition-all active:scale-95"
                                            title="Excluir Permanentemente"
                                        >
                                            <Icon name="delete_forever" size={20} />
                                        </button>
                                    </>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

// MINI CALENDAR COMPONENT
const MiniCalendar: React.FC<{ selectedDate: Date, onSelectDate: (d: Date) => void }> = ({ selectedDate, onSelectDate }) => {
    const [currentMonth, setCurrentMonth] = useState(new Date(selectedDate));
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        setMounted(true);
    }, []);

    if (!mounted) return null; // Avoid hydration mismatch

    const getDaysInMonth = (year: number, month: number) => new Date(year, month + 1, 0).getDate();
    const getFirstDayOfMonth = (year: number, month: number) => new Date(year, month, 1).getDay();

    const renderDays = () => {
        const year = currentMonth.getFullYear();
        const month = currentMonth.getMonth();
        const daysInMonth = getDaysInMonth(year, month);
        const startDay = getFirstDayOfMonth(year, month);

        const days = [];

        // Empty slots for prev month
        for (let i = 0; i < startDay; i++) {
            days.push(<div key={`empty-${i}`} className="w-8 h-8"></div>);
        }

        // Days
        for (let i = 1; i <= daysInMonth; i++) {
            const date = new Date(year, month, i);
            const isSelected = date.toDateString() === selectedDate.toDateString();
            const isToday = date.toDateString() === new Date().toDateString();

            days.push(
                <button
                    key={i}
                    onClick={() => onSelectDate(date)}
                    className={`w-8 h-8 rounded-full flex items-center justify-center text-sm transition-all
                        ${isSelected ? 'bg-indigo-600 text-white shadow-md shadow-indigo-200' : 'hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-300'}
                        ${isToday && !isSelected ? 'border border-indigo-500 text-indigo-600 font-bold' : ''}
                    `}
                >
                    {i}
                </button>
            );
        }
        return days;
    };

    return (
        <div className="w-full">
            <div className="flex justify-between items-center mb-4">
                <h4 className="font-bold text-gray-800 dark:text-white capitalize">
                    {currentMonth.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}
                </h4>
                <div className="flex gap-1">
                    <button onClick={() => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() - 1, 1))} className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full text-gray-500">
                        <Icon name="chevron_left" size={20} />
                    </button>
                    <button onClick={() => setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + 1, 1))} className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-full text-gray-500">
                        <Icon name="chevron_right" size={20} />
                    </button>
                </div>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center mb-2">
                {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d, i) => (
                    <div key={i} className="text-xs font-bold text-gray-400">{d}</div>
                ))}
            </div>
            <div className="grid grid-cols-7 gap-1 justify-items-center">
                {renderDays()}
            </div>
        </div>
    );
};
