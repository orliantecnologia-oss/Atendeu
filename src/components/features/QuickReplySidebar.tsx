import React, { useState, useEffect, useCallback } from 'react';
import { authFetch, getApiUrl } from '../../services/api';
import { Icon } from '../ui/Icon';
import { QuickReplyCard } from './QuickReplyCard';
import type { QuickReply, QuickReplyCategory } from '../../types/quickReply';

interface QuickReplySidebarProps {
    isOpen: boolean;
    onClose: () => void;
    selectedSessionId: string | null;
    selectedChatId: string | null;
    onUseReply: (reply: QuickReply) => void;
    onOpenManager: () => void;
}

export const QuickReplySidebar: React.FC<QuickReplySidebarProps> = ({
    isOpen,
    onClose,
    selectedSessionId,
    selectedChatId,
    onUseReply,
    onOpenManager
}) => {
    const [categories, setCategories] = useState<QuickReplyCategory[]>([]);
    const [quickReplies, setQuickReplies] = useState<QuickReply[]>([]);
    const [suggestions, setSuggestions] = useState<QuickReply[]>([]);
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);
    const [loading, setLoading] = useState(false);
    const [loadingSuggestions, setLoadingSuggestions] = useState(false);

    // Edit/Create State
    const [showForm, setShowForm] = useState(false);
    const [editingReply, setEditingReply] = useState<QuickReply | null>(null);
    const [formData, setFormData] = useState({
        category_id: 0,
        title: '',
        content: '',
        variables: [] as string[]
    });

    // Load categories
    useEffect(() => {
        loadCategories();
    }, []);

    // Load quick replies
    useEffect(() => {
        if (isOpen) {
            loadQuickReplies();
        }
    }, [isOpen, selectedSessionId]);

    // Load AI suggestions
    useEffect(() => {
        if (isOpen && selectedChatId && selectedSessionId) {
            loadSuggestions();
        }
    }, [isOpen, selectedChatId, selectedSessionId]);

    const loadCategories = async () => {
        try {
            const res = await authFetch(getApiUrl('/api/quick-replies/categories'));
            if (res.ok) {
                const data = await res.json();
                setCategories(data);
            }
        } catch (error) {
            console.error('Error loading categories:', error);
        }
    };

    const loadQuickReplies = async () => {
        setLoading(true);
        try {
            const url = new URL(getApiUrl('/api/quick-replies'), window.location.href);
            if (selectedSessionId) {
                url.searchParams.set('sessionId', selectedSessionId);
            }
            if (searchQuery) {
                url.searchParams.set('search', searchQuery);
            }

            const res = await authFetch(url.toString());
            if (res.ok) {
                const data = await res.json();
                setQuickReplies(data);
            }
        } catch (error) {
            console.error('Error loading quick replies:', error);
        } finally {
            setLoading(false);
        }
    };

    const loadSuggestions = async () => {
        setLoadingSuggestions(true);
        try {
            const res = await authFetch(getApiUrl('/api/quick-replies/suggest'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    chatId: selectedChatId,
                    sessionId: selectedSessionId
                })
            });

            if (res.ok) {
                const data = await res.json();
                setSuggestions(data);
            }
        } catch (error) {
            console.error('Error loading suggestions:', error);
        } finally {
            setLoadingSuggestions(false);
        }
    };

    // Debounced search
    useEffect(() => {
        const timer = setTimeout(() => {
            if (searchQuery.length > 0 || searchQuery.length === 0) {
                loadQuickReplies();
            }
        }, 300);

        return () => clearTimeout(timer);
    }, [searchQuery]);

    const handleUseReply = async (reply: QuickReply) => {
        try {
            // Increment usage count
            await authFetch(getApiUrl(`/api/quick-replies/${reply.id}/use`), {
                method: 'POST'
            });

            // Call parent handler
            onUseReply(reply);

            // Reload to update usage count
            setTimeout(loadQuickReplies, 500);
        } catch (error) {
            console.error('Error incrementing usage:', error);
            onUseReply(reply);
        }
    };

    const handleDelete = async (id: number) => {
        if (!confirm('Tem certeza que deseja excluir esta resposta?')) return;
        try {
            const res = await authFetch(getApiUrl(`/api/quick-replies/${id}`), {
                method: 'DELETE'
            });
            if (res.ok) {
                loadQuickReplies();
            }
        } catch (error) {
            console.error('Error deleting reply:', error);
        }
    };

    const handleSave = async () => {
        try {
            const url = editingReply
                ? getApiUrl(`/api/quick-replies/${editingReply.id}`)
                : getApiUrl('/api/quick-replies');

            const method = editingReply ? 'PUT' : 'POST';

            const res = await authFetch(url, {
                method,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    ...formData,
                    session_id: selectedSessionId // Optional: Bind to current session if creating
                })
            });

            if (res.ok) {
                loadQuickReplies();
                setShowForm(false);
                setEditingReply(null);
                setFormData({ category_id: 0, title: '', content: '', variables: [] });
            }
        } catch (error) {
            console.error('Error saving reply:', error);
            alert('Erro ao salvar resposta');
        }
    };

    const openEdit = (reply: QuickReply) => {
        setEditingReply(reply);
        setFormData({
            category_id: reply.category_id,
            title: reply.title,
            content: reply.content,
            variables: reply.variables || []
        });
        setShowForm(true);
    };

    const openCreate = () => {
        setEditingReply(null);
        setFormData({
            category_id: selectedCategoryId || (categories[0]?.id || 0),
            title: '',
            content: '',
            variables: []
        });
        setShowForm(true);
    };

    // Filter by category
    const filteredReplies = selectedCategoryId
        ? quickReplies.filter(r => r.category_id === selectedCategoryId)
        : quickReplies;

    if (!isOpen) return null;

    return (
        <div className="w-80 bg-white dark:bg-[#1f2c34] border-l border-gray-200 dark:border-gray-800 flex flex-col h-full animate-slide-in">
            {/* Header */}
            <div className="p-4 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <Icon name="bolt" className="text-primary" />
                    <h3 className="font-bold text-gray-800 dark:text-gray-100">Respostas Rápidas</h3>
                </div>
                <button
                    onClick={onClose}
                    className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded transition-colors"
                >
                    <Icon name="close" size={20} className="text-gray-500 dark:text-gray-400" />
                </button>
            </div>

            {/* Edit/Create Form Overlay */}
            {showForm && (
                <div className="absolute inset-0 bg-white dark:bg-[#1f2c34] z-20 flex flex-col animate-fade-in">
                    <div className="p-4 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between bg-gray-50 dark:bg-[#0b141a]">
                        <h3 className="font-bold text-gray-800 dark:text-gray-100">
                            {editingReply ? 'Editar Resposta' : 'Nova Resposta'}
                        </h3>
                        <button
                            onClick={() => setShowForm(false)}
                            className="p-1 hover:bg-gray-200 dark:hover:bg-gray-700 rounded"
                        >
                            <Icon name="close" size={18} />
                        </button>
                    </div>
                    <div className="p-4 flex-1 overflow-y-auto space-y-4">
                        <div>
                            <label className="text-xs font-bold text-gray-500 uppercase">Categoria</label>
                            <select
                                value={formData.category_id}
                                onChange={e => setFormData({ ...formData, category_id: parseInt(e.target.value) })}
                                className="w-full mt-1 p-2 bg-gray-50 dark:bg-[#0b141a] border border-gray-200 dark:border-gray-700 rounded-lg text-sm"
                            >
                                <option value={0}>Selecione...</option>
                                {categories.map(c => (
                                    <option key={c.id} value={c.id}>{c.name}</option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="text-xs font-bold text-gray-500 uppercase">Título</label>
                            <input
                                type="text"
                                value={formData.title}
                                onChange={e => setFormData({ ...formData, title: e.target.value })}
                                className="w-full mt-1 p-2 bg-gray-50 dark:bg-[#0b141a] border border-gray-200 dark:border-gray-700 rounded-lg text-sm"
                                placeholder="Ex: Saudação"
                            />
                        </div>
                        <div>
                            <label className="text-xs font-bold text-gray-500 uppercase">Conteúdo</label>
                            <textarea
                                value={formData.content}
                                onChange={e => setFormData({ ...formData, content: e.target.value })}
                                className="w-full mt-1 p-2 bg-gray-50 dark:bg-[#0b141a] border border-gray-200 dark:border-gray-700 rounded-lg text-sm h-32 resize-none"
                                placeholder="Mensagem..."
                            />
                        </div>
                        <div className="pt-2">
                            <button
                                onClick={handleSave}
                                disabled={!formData.title || !formData.content || !formData.category_id}
                                className="w-full py-2 bg-primary hover:bg-primary-dark text-white rounded-lg font-bold text-sm transition-colors disabled:opacity-50"
                            >
                                Salvar
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Search */}
            <div className="p-3 border-b border-gray-200 dark:border-gray-800">
                <div className="relative">
                    <Icon
                        name="search"
                        size={18}
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
                    />
                    <input
                        type="text"
                        placeholder="Buscar respostas..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full pl-10 pr-3 py-2 bg-gray-50 dark:bg-[#0b141a] border border-gray-200 dark:border-gray-700 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary/50"
                    />
                </div>
            </div>

            {/* AI Suggestions */}
            {suggestions.length > 0 && (
                <div className="p-3 border-b border-gray-200 dark:border-gray-800 bg-gradient-to-r from-blue-50 to-purple-50 dark:from-blue-900/10 dark:to-purple-900/10">
                    <div className="flex items-center gap-2 mb-2">
                        <Icon name="auto_awesome" size={16} className="text-purple-600 dark:text-purple-400" />
                        <span className="text-xs font-bold text-purple-600 dark:text-purple-400">
                            Sugerido por IA
                        </span>
                    </div>
                    <div className="space-y-2">
                        {suggestions.map(reply => (
                            <QuickReplyCard
                                key={reply.id}
                                reply={reply}
                                onUse={handleUseReply}
                                compact
                            />
                        ))}
                    </div>
                </div>
            )}

            {/* Category Filter */}
            <div className="p-3 border-b border-gray-200 dark:border-gray-800">
                <div className="flex flex-wrap gap-2">
                    <button
                        onClick={() => setSelectedCategoryId(null)}
                        className={`px-3 py-1 rounded-full text-xs font-bold transition-all ${selectedCategoryId === null
                            ? 'bg-primary text-white'
                            : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
                            }`}
                    >
                        Todas
                    </button>
                    {categories.map(cat => (
                        <button
                            key={cat.id}
                            onClick={() => setSelectedCategoryId(cat.id)}
                            className={`px-3 py-1 rounded-full text-xs font-bold transition-all flex items-center gap-1 ${selectedCategoryId === cat.id
                                ? 'text-white'
                                : 'text-gray-600 dark:text-gray-300 hover:opacity-80'
                                }`}
                            style={{
                                backgroundColor: selectedCategoryId === cat.id ? cat.color : `${cat.color}15`
                            }}
                        >
                            <Icon name={cat.icon} size={14} />
                            <span>{cat.name}</span>
                        </button>
                    ))}
                </div>
            </div>

            {/* Quick Replies List */}
            <div className="flex-1 overflow-y-auto p-3 space-y-2 custom-scrollbar">
                {loading ? (
                    <div className="flex items-center justify-center py-8">
                        <div className="animate-spin">
                            <Icon name="refresh" className="text-primary" size={24} />
                        </div>
                    </div>
                ) : filteredReplies.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-12 text-gray-400">
                        <Icon name="inbox" size={48} className="mb-3 opacity-30" />
                        <p className="text-sm text-center">
                            {searchQuery
                                ? 'Nenhuma resposta encontrada'
                                : 'Nenhuma resposta rápida ainda'}
                        </p>
                        <button
                            onClick={onOpenManager}
                            className="mt-3 text-sm text-primary hover:underline font-medium"
                        >
                            Criar primeira resposta
                        </button>
                    </div>
                ) : (
                    filteredReplies.map(reply => (
                        <QuickReplyCard
                            key={reply.id}
                            reply={reply}
                            onUse={handleUseReply}
                            onEdit={openEdit}
                            onDelete={handleDelete}
                        />
                    ))
                )}
            </div>

            {/* Footer */}
            <div className="p-3 border-t border-gray-200 dark:border-gray-800 flex items-center justify-between bg-gray-50 dark:bg-[#0b141a]">
                <span className="text-xs text-gray-500">
                    {filteredReplies.length} {filteredReplies.length === 1 ? 'resposta' : 'respostas'}
                </span>
                <button
                    onClick={openCreate} // Using our new openCreate
                    className="flex items-center gap-1 px-3 py-1.5 bg-primary hover:bg-primary-dark text-white text-xs font-bold rounded-lg transition-colors"
                >
                    <Icon name="add" size={14} />
                    <span>Nova</span>
                </button>
            </div>
        </div>
    );
};
