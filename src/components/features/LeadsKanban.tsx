import React, { useState, useEffect, useRef, FormEvent } from 'react';
import { authFetch, getApiUrl } from '../../services/api';
import { DragDropContext, Droppable, Draggable, DropResult } from '@hello-pangea/dnd';
import { useSocket } from '../../hooks/useSocket';
import { Icon } from '../ui/Icon';

// --- TYPES ---
interface Lead {
    id: string;
    chatId: string;
    name: string;
    status: string;
    temperature: 'cold' | 'warm' | 'hot';
    summary: string;
    lastUpdate: number;
    profilePicUrl?: string;
    tags?: string[];
}

interface Column {
    id: string;
    title: string;
    color: string;
}

interface Session {
    id: string;
    name: string;
    status: {
        connected: boolean;
        qr: string | null;
    };
    config: any;
}

// --- MODAL COMPONENT ---
interface ColumnModalProps {
    isOpen: boolean;
    mode: 'create' | 'edit';
    initialTitle?: string;
    initialColor?: string;
    onClose: () => void;
    onSave: (title: string, color: string) => void;
}

const ColumnModal: React.FC<ColumnModalProps> = ({ isOpen, mode, initialTitle = '', initialColor = '#3B82F6', onClose, onSave }) => {
    const [title, setTitle] = useState(initialTitle);
    const [color, setColor] = useState(initialColor);

    useEffect(() => {
        if (isOpen) {
            setTitle(initialTitle);
            setColor(initialColor);
        }
    }, [isOpen, initialTitle, initialColor]);

    if (!isOpen) return null;

    const colors = ['#3B82F6', '#EAB308', '#F97316', '#22C55E', '#8B5CF6', '#EC4899', '#6366F1', '#14B8A6'];

    const handleSubmit = (e: FormEvent) => {
        e.preventDefault();
        if (title.trim()) onSave(title, color);
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
            <div className="bg-white dark:bg-[#1e293b] rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-fade-in">
                <div className="px-6 py-4 border-b border-gray-100 dark:border-gray-700 flex justify-between items-center">
                    <h3 className="text-lg font-bold text-gray-800 dark:text-white">
                        {mode === 'create' ? 'Nova Coluna' : 'Editar Coluna'}
                    </h3>
                    <button onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200">
                        <Icon name="close" size={20} />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="p-6 space-y-4">
                    <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-1.5">Nome da Coluna</label>
                        <input
                            type="text"
                            value={title}
                            onChange={e => setTitle(e.target.value)}
                            className="w-full px-4 py-2 bg-gray-50 dark:bg-[#0b1120] border border-gray-200 dark:border-gray-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/50 transition-all font-medium text-gray-800 dark:text-gray-100"
                            placeholder="Ex: Em Negociação"
                            autoFocus
                        />
                    </div>

                    <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase tracking-wide mb-2">Cor de Destaque</label>
                        <div className="flex flex-wrap gap-3">
                            {colors.map(c => (
                                <button
                                    key={c}
                                    type="button"
                                    onClick={() => setColor(c)}
                                    className={`w-8 h-8 rounded-full transition-all ${color === c ? 'ring-2 ring-offset-2 ring-gray-400 scale-110' : 'hover:scale-110'}`}
                                    style={{ backgroundColor: c }}
                                />
                            ))}
                        </div>
                    </div>

                    <div className="pt-4 flex justify-end gap-3">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 text-gray-500 font-bold hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors"
                        >
                            Cancelar
                        </button>
                        <button
                            type="submit"
                            className="px-6 py-2 bg-primary text-white font-bold rounded-lg shadow-lg shadow-primary/30 hover:bg-primary-dark transition-all transform hover:-translate-y-0.5"
                        >
                            Salvar
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};

export const LeadsKanban: React.FC = () => {
    const [sessions, setSessions] = useState<Session[]>([]);
    const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
    const [leads, setLeads] = useState<Lead[]>([]);
    const [columns, setColumns] = useState<Column[]>([]);
    const [isConnected, setIsConnected] = useState(false);

    // Modal State
    const [modalOpen, setModalOpen] = useState(false);
    const [modalMode, setModalMode] = useState<'create' | 'edit'>('create');
    const [editingCol, setEditingCol] = useState<Column | null>(null);

    // --- SOCKET CONNECTION ---
    const fetchSessions = async () => {
        try {
            const res = await authFetch(getApiUrl('/api/sessions'));
            if (res.ok) {
                const data: Session[] = await res.json();
                setSessions(data);
                if (data.length > 0 && !selectedSessionId) {
                    setSelectedSessionId(data[0].id);
                }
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
            connect: () => setIsConnected(true),
            disconnect: () => setIsConnected(false),
            sessions: (data: Session[]) => {
                setSessions(data);
                if (data.length > 0 && !selectedSessionId) {
                    setSelectedSessionId(data[0].id);
                }
            },
            configUpdated: ({ sessionId, config }: any) => {
                setSessions(prev => prev.map(s => s.id === sessionId ? { ...s, config: { ...s.config, ...config } } : s));
            },
            leadUpdated: ({ sessionId, lead }: any) => {
                if (sessionId !== selectedSessionId) return;
                setLeads(prev => {
                    const exists = prev.find(l => l.id === lead.id);
                    if (exists) {
                        return prev.map(l => l.id === lead.id ? lead : l);
                    } else {
                        return [...prev, lead];
                    }
                });
            },
            columnsUpdated: ({ sessionId, columns }: any) => {
                if (sessionId !== selectedSessionId) return;
                setColumns(columns);
            }
        }
    });

    // Initial Fetch
    const fetchData = async () => {
        if (!selectedSessionId) return;
        try {
            const [resLeads, resCols] = await Promise.all([
                authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/leads`)),
                authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/columns`))
            ]);

            if (resLeads.ok) setLeads(await resLeads.json());
            if (resCols.ok) setColumns(await resCols.json());
        } catch (e) {
            console.error('Erro ao buscar dados iniciais', e);
        }
    };

    useEffect(() => {
        if (selectedSessionId) fetchData();
        // Polling de fallback (30s)
        const interval = setInterval(fetchData, 30000);
        return () => clearInterval(interval);
    }, [selectedSessionId]);

    // --- ACTIONS ---
    const onDragEnd = async (result: DropResult) => {
        if (!result.destination) return;
        const { draggableId, destination } = result;
        if (destination.droppableId === result.source.droppableId) return;

        // Optimistic UI Update
        const updatedLeads = leads.map(l =>
            l.id === draggableId ? { ...l, status: destination.droppableId } : l
        );
        setLeads(updatedLeads);

        // API Call
        const lead = leads.find(l => l.id === draggableId);
        if (lead && selectedSessionId) {
            try {
                // Backend will emit 'leadUpdated', confirming the change
                await authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/leads/${lead.chatId}/status`), {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ status: destination.droppableId })
                });
            } catch (e) {
                console.error('Erro ao mover lead', e);
                fetchData(); // Revert on failure
            }
        }
    };

    // Modal Handlers
    const openCreateModal = () => {
        setModalMode('create');
        setEditingCol(null);
        setModalOpen(true);
    };

    const openEditModal = (col: Column) => {
        setModalMode('edit');
        setEditingCol(col);
        setModalOpen(true);
    };

    const handleModalSave = async (title: string, color: string) => {
        if (!selectedSessionId) return;
        setModalOpen(false);

        try {
            if (modalMode === 'create') {
                await authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/columns`), {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ title, color })
                });
            } else if (editingCol) {
                await authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/columns/${editingCol.id}`), {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ title, color })
                });
            }
        } catch (e) {
            console.error(e);
            alert('Erro ao salvar coluna');
        }
    };

    const handleDeleteColumn = async (colId: string) => {
        if (!selectedSessionId) return;
        if (!confirm("Tem certeza que deseja excluir esta coluna?")) return;
        try {
            await authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/columns/${colId}`), {
                method: 'DELETE'
            });
        } catch (e) {
            console.error(e);
        }
    };

    // Carousel Helper
    const carouselRef = useRef<HTMLDivElement>(null);
    const scrollCarousel = (direction: 'left' | 'right') => {
        if (carouselRef.current) {
            carouselRef.current.scrollBy({ left: direction === 'left' ? -200 : 200, behavior: 'smooth' });
        }
    };

    const getTemperatureConfig = (temp: string) => {
        switch (temp) {
            case 'hot': return { icon: 'local_fire_department', color: 'text-red-500', label: 'Quente' };
            case 'warm': return { icon: 'wb_sunny', color: 'text-orange-400', label: 'Morno' };
            default: return { icon: 'ac_unit', color: 'text-blue-300', label: 'Frio' };
        }
    };

    return (
        <div className="flex h-full flex-col bg-[#f8fafc] dark:bg-[#0b1120] relative overflow-hidden -m-4 sm:-m-6">
            <ColumnModal
                isOpen={modalOpen}
                mode={modalMode}
                initialTitle={editingCol?.title}
                initialColor={editingCol?.color}
                onClose={() => setModalOpen(false)}
                onSave={handleModalSave}
            />

            {/* --- HEADER --- */}
            <div className="flex flex-col md:flex-row items-center justify-between px-8 py-5 bg-white/80 dark:bg-[#1e293b]/80 backdrop-blur-md border-b border-gray-200 dark:border-gray-800 z-10 sticky top-0 shadow-sm gap-4">
                <div className="flex items-center gap-4 self-start md:self-auto">
                    <div className="bg-orange-100 dark:bg-orange-900/30 p-3 rounded-xl text-orange-600 dark:text-orange-400 shadow-inner">
                        <Icon name="view_kanban" size={28} />
                    </div>
                    <div>
                        <h1 className="text-2xl font-bold text-gray-800 dark:text-white leading-tight">CRM & Pipeline</h1>
                        <p className="text-sm text-gray-500 font-medium tracking-wide">
                            Gestão de Leads
                            {isConnected && <span className="ml-2 w-2 h-2 inline-block rounded-full bg-green-500 animate-pulse" title="Conectado em Tempo Real"></span>}
                        </p>
                    </div>
                    <button
                        onClick={openCreateModal}
                        disabled={!selectedSessionId}
                        className="ml-4 px-4 py-2 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 rounded-lg text-sm font-bold flex items-center gap-2 transition-colors border border-gray-200 dark:border-gray-600"
                    >
                        <Icon name="add" size={18} /> Nova Coluna
                    </button>
                </div>

                {/* BOT CAROUSEL */}
                {sessions.length > 1 && (
                    <div className="relative group/carousel w-full md:w-auto overflow-hidden">
                        {/* Navigation Arrows (Simplified logic) */}
                        {/* ... (Existing Carousel Code) */}
                        <div ref={carouselRef} className="flex gap-3 overflow-x-auto scrollbar-none snap-x snap-mandatory max-w-full md:max-w-[500px] px-2 py-1">
                            {sessions.map((session) => (
                                <button
                                    key={session.id}
                                    onClick={() => setSelectedSessionId(session.id)}
                                    className={`flex-shrink-0 snap-center flex items-center gap-3 px-4 py-2 rounded-xl border transition-all duration-200 min-w-[160px] ${selectedSessionId === session.id
                                        ? 'bg-primary/10 border-primary shadow-lg shadow-primary/10 ring-1 ring-primary'
                                        : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600 opacity-70 hover:opacity-100'
                                        }`}
                                >
                                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center text-sm font-bold shadow-sm ${selectedSessionId === session.id ? 'bg-primary text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-500'}`}>
                                        {session.name?.[0]?.toUpperCase() || 'B'}
                                    </div>
                                    <div className="text-left overflow-hidden">
                                        <p className={`text-sm font-bold truncate max-w-[100px] ${selectedSessionId === session.id ? 'text-primary' : 'text-gray-700 dark:text-gray-300'}`}>{session.name || 'Bot'}</p>
                                        <div className="flex items-center gap-1">
                                            <div className={`w-1.5 h-1.5 rounded-full ${session.status.connected ? 'bg-green-500 animate-pulse' : 'bg-red-500'}`} />
                                            <span className="text-[10px] text-gray-400">{session.status.connected ? 'ON' : 'OFF'}</span>
                                        </div>
                                    </div>
                                </button>
                            ))}
                        </div>
                    </div>
                )}
            </div>

            {/* --- KANBAN BOARD --- */}
            <div className={`flex-1 overflow-x-auto overflow-y-hidden p-6 custom-scrollbar ${!selectedSessionId ? 'items-center justify-center' : ''}`}>
                {!selectedSessionId ? (
                    <div className="flex flex-col items-center justify-center h-full text-gray-400">
                        <Icon name="view_kanban" size={48} className="mb-4 opacity-30" />
                        <p>Selecione um bot para ver o pipeline.</p>
                    </div>
                ) : (
                    <DragDropContext onDragEnd={onDragEnd}>
                        <div className="flex gap-6 h-full min-w-max pb-4">
                            {columns.map((col) => {
                                const colLeads = leads.filter((l) => l.status === col.id);
                                return (
                                    <div key={col.id} className="w-80 flex-shrink-0 flex flex-col max-h-full">
                                        <div className="flex items-center justify-between mb-4 px-1 group/col">
                                            <div className="flex items-center gap-3">
                                                <div className="w-3 h-3 rounded-full shadow-sm" style={{ backgroundColor: col.color }} />
                                                <h3 className="font-bold text-gray-700 dark:text-gray-200 text-sm uppercase tracking-wide">{col.title}</h3>
                                                <span className="bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300 text-[10px] font-bold px-2 py-0.5 rounded-full">{colLeads.length}</span>
                                            </div>
                                            <div className="opacity-0 group-hover/col:opacity-100 transition-opacity flex gap-1">
                                                <button onClick={() => openEditModal(col)} className="p-1 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-400 hover:text-blue-500">
                                                    <Icon name="edit" size={14} />
                                                </button>
                                                <button onClick={() => handleDeleteColumn(col.id)} className="p-1 hover:bg-gray-200 dark:hover:bg-gray-700 rounded text-gray-400 hover:text-red-500">
                                                    <Icon name="delete" size={14} />
                                                </button>
                                            </div>
                                        </div>

                                        <Droppable droppableId={col.id}>
                                            {(provided, snapshot) => (
                                                <div
                                                    {...provided.droppableProps}
                                                    ref={provided.innerRef}
                                                    className={`flex-1 bg-gray-100/50 dark:bg-[#1e293b]/50 rounded-2xl p-3 overflow-y-auto custom-scrollbar border-2 transition-all ${snapshot.isDraggingOver ? 'border-primary/50 bg-primary/5' : 'border-transparent'}`}
                                                >
                                                    {colLeads.map((lead, index) => {
                                                        const tempConfig = getTemperatureConfig(lead.temperature);
                                                        return (
                                                            <Draggable key={lead.id} draggableId={lead.id} index={index}>
                                                                {(provided, snapshot) => (
                                                                    <div
                                                                        ref={provided.innerRef}
                                                                        {...provided.draggableProps}
                                                                        {...provided.dragHandleProps}
                                                                        className={`bg-white dark:bg-[#1e293b] p-4 rounded-xl shadow-sm border border-gray-200 dark:border-gray-700 mb-3 group hover:shadow-md transition-all ${snapshot.isDragging ? 'rotate-2 shadow-xl ring-2 ring-primary z-50' : ''}`}
                                                                    >
                                                                        <div className="flex items-start justify-between mb-3">
                                                                            <div className="flex items-center gap-3">
                                                                                {lead.profilePicUrl ? (
                                                                                    <img src={lead.profilePicUrl} className="w-10 h-10 rounded-full object-cover border border-gray-100 dark:border-gray-700" alt="" />
                                                                                ) : (
                                                                                    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-gray-100 to-gray-200 dark:from-gray-700 dark:to-gray-800 flex items-center justify-center text-gray-500 font-bold border border-gray-200 dark:border-gray-600">{lead.name[0]?.toUpperCase()}</div>
                                                                                )}
                                                                                <div>
                                                                                    <h4 className="font-bold text-sm text-gray-800 dark:text-gray-200 line-clamp-1">{lead.name}</h4>
                                                                                    <p className="text-[10px] text-gray-400 font-mono">{lead.chatId?.split('@')[0] || 'ID Indisponível'}</p>
                                                                                </div>
                                                                            </div>
                                                                            <div className={`p-1.5 rounded-full bg-gray-50 dark:bg-gray-800 ${tempConfig.color}`} title={`Temperatura: ${tempConfig.label}`}>
                                                                                <Icon name={tempConfig.icon} size={16} />
                                                                            </div>
                                                                        </div>
                                                                        <p className="text-xs text-gray-500 dark:text-gray-400 line-clamp-3 mb-3 bg-gray-50 dark:bg-gray-800/50 p-2 rounded-lg italic">"{lead.summary}"</p>
                                                                        {lead.tags && lead.tags.length > 0 && (
                                                                            <div className="flex flex-wrap gap-1 mb-3">
                                                                                {lead.tags.map(tag => (
                                                                                    <span key={tag} className="px-1.5 py-0.5 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 text-[9px] font-bold rounded uppercase tracking-wider">#{tag}</span>
                                                                                ))}
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                )}
                                                            </Draggable>
                                                        );
                                                    })}
                                                    {provided.placeholder}
                                                </div>
                                            )}
                                        </Droppable>
                                    </div>
                                );
                            })}

                            <button onClick={openCreateModal} className="w-80 flex-shrink-0 h-16 border-2 border-dashed border-gray-300 dark:border-gray-700 rounded-2xl flex items-center justify-center gap-2 text-gray-400 hover:text-primary hover:border-primary hover:bg-primary/5 transition-all group">
                                <Icon name="add" className="group-hover:scale-110 transition-transform" />
                                <span className="font-bold">Adicionar Coluna</span>
                            </button>
                        </div>
                    </DragDropContext>
                )}
            </div>
        </div>
    );
};
