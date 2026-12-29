import React, { useState, useEffect } from 'react';
import { authFetch, getApiUrl } from '../../services/api';
import { Icon } from '../ui/Icon';
import type { QuickReply, QuickReplyCategory, QuickReplyFormData } from '../../types/quickReply';

export const QuickReplyManager: React.FC = () => {
    const [categories, setCategories] = useState<QuickReplyCategory[]>([]);
    const [quickReplies, setQuickReplies] = useState<QuickReply[]>([]);
    const [selectedCategory, setSelectedCategory] = useState<number | null>(null);
    const [editingReply, setEditingReply] = useState<QuickReply | null>(null);
    const [showReplyForm, setShowReplyForm] = useState(false);
    const [showCategoryForm, setShowCategoryForm] = useState(false);

    // Form state
    const [formData, setFormData] = useState<QuickReplyFormData>({
        category_id: 0,
        title: '',
        content: '',
        variables: []
    });

    const [categoryFormData, setCategoryFormData] = useState({
        name: '',
        icon: 'folder',
        color: '#6B7280',
        display_order: 0
    });

    const [selectedFile, setSelectedFile] = useState<File | null>(null);
    const [sessions, setSessions] = useState<any[]>([]);

    useEffect(() => {
        loadCategories();
        loadQuickReplies();
        loadSessions();
    }, []);

    const loadSessions = async () => {
        try {
            const res = await authFetch(getApiUrl('/api/sessions'));
            if (res.ok) setSessions(await res.json());
        } catch (e) {
            console.error('Error loading sessions:', e);
        }
    };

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
        try {
            const res = await authFetch(getApiUrl('/api/quick-replies'));
            if (res.ok) {
                const data = await res.json();
                setQuickReplies(data);
            }
        } catch (error) {
            console.error('Error loading quick replies:', error);
        }
    };

    const handleCreateReply = async () => {
        try {
            const res = await authFetch(getApiUrl('/api/quick-replies'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(formData)
            });

            if (res.ok) {
                const newReply = await res.json();

                // Upload Media if exists
                if (selectedFile) {
                    const mediaData = new FormData();
                    mediaData.append('file', selectedFile);
                    await authFetch(getApiUrl(`/api/quick-replies/${newReply.id}/media`), {
                        method: 'POST',
                        body: mediaData
                    });
                }

                loadQuickReplies();
                setShowReplyForm(false);
                resetForm();
            }
        } catch (error) {
            console.error('Error creating reply:', error);
            alert('Erro ao criar resposta rápida');
        }
    };

    const handleUpdateReply = async () => {
        if (!editingReply) return;

        try {
            const res = await authFetch(getApiUrl(`/api/quick-replies/${editingReply.id}`), {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(formData)
            });

            if (res.ok) {
                // Upload Media if exists (new file selected)
                if (selectedFile) {
                    const mediaData = new FormData();
                    mediaData.append('file', selectedFile);
                    await authFetch(getApiUrl(`/api/quick-replies/${editingReply.id}/media`), {
                        method: 'POST',
                        body: mediaData
                    });
                }

                loadQuickReplies();
                setShowReplyForm(false);
                setEditingReply(null);
                resetForm();
            }
        } catch (error) {
            console.error('Error updating reply:', error);
            alert('Erro ao atualizar resposta rápida');
        }
    };

    const handleDeleteReply = async (id: number) => {
        if (!confirm('Tem certeza que deseja deletar esta resposta rápida?')) return;

        try {
            const res = await authFetch(getApiUrl(`/api/quick-replies/${id}`), {
                method: 'DELETE'
            });

            if (res.ok) {
                loadQuickReplies();
            }
        } catch (error) {
            console.error('Error deleting reply:', error);
            alert('Erro ao deletar resposta rápida');
        }
    };

    const handleCreateCategory = async () => {
        try {
            const res = await authFetch(getApiUrl('/api/quick-replies/categories'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(categoryFormData)
            });

            if (res.ok) {
                loadCategories();
                setShowCategoryForm(false);
                setCategoryFormData({ name: '', icon: 'folder', color: '#6B7280', display_order: 0 });
            }
        } catch (error) {
            console.error('Error creating category:', error);
            alert('Erro ao criar categoria');
        }
    };

    const resetForm = () => {
        setFormData({
            category_id: 0,
            title: '',
            content: '',
            variables: []
        });
    };

    const openEditForm = (reply: QuickReply) => {
        setEditingReply(reply);
        setFormData({
            category_id: reply.category_id,
            title: reply.title,
            content: reply.content,
            variables: reply.variables || []
        });
        setShowReplyForm(true);
    };

    const filteredReplies = selectedCategory
        ? quickReplies.filter(r => r.category_id === selectedCategory)
        : quickReplies;

    return (
        <div className="h-screen bg-gray-50 dark:bg-[#0b141a] flex">
            {/* Sidebar - Categories */}
            <div className="w-64 bg-white dark:bg-[#1f2c34] border-r border-gray-200 dark:border-gray-800 flex flex-col">
                <div className="p-4 border-b border-gray-200 dark:border-gray-800">
                    <h2 className="font-bold text-lg text-gray-800 dark:text-gray-100">Categorias</h2>
                </div>

                <div className="flex-1 overflow-y-auto p-2">
                    <button
                        onClick={() => setSelectedCategory(null)}
                        className={`w-full text-left px-3 py-2 rounded-lg mb-1 transition-colors ${selectedCategory === null
                            ? 'bg-primary/10 text-primary font-bold'
                            : 'text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'
                            }`}
                    >
                        <div className="flex items-center gap-2">
                            <Icon name="apps" size={18} />
                            <span>Todas</span>
                            <span className="ml-auto text-xs bg-gray-200 dark:bg-gray-700 px-2 py-0.5 rounded-full">
                                {quickReplies.length}
                            </span>
                        </div>
                    </button>

                    {categories.map(cat => {
                        const count = quickReplies.filter(r => r.category_id === cat.id).length;
                        return (
                            <button
                                key={cat.id}
                                onClick={() => setSelectedCategory(cat.id)}
                                className={`w-full text-left px-3 py-2 rounded-lg mb-1 transition-colors ${selectedCategory === cat.id
                                    ? 'font-bold'
                                    : 'hover:opacity-80'
                                    }`}
                                style={{
                                    backgroundColor: selectedCategory === cat.id ? `${cat.color}20` : 'transparent',
                                    color: selectedCategory === cat.id ? cat.color : undefined
                                }}
                            >
                                <div className="flex items-center gap-2">
                                    <Icon name={cat.icon} size={18} />
                                    <span className="flex-1">{cat.name}</span>
                                    <span className="text-xs bg-gray-200 dark:bg-gray-700 px-2 py-0.5 rounded-full">
                                        {count}
                                    </span>
                                </div>
                            </button>
                        );
                    })}
                </div>

                <div className="p-3 border-t border-gray-200 dark:border-gray-800">
                    <button
                        onClick={() => setShowCategoryForm(true)}
                        className="w-full px-3 py-2 bg-primary hover:bg-primary-dark text-white rounded-lg text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                    >
                        <Icon name="add" size={18} />
                        Nova Categoria
                    </button>
                </div>
            </div>

            {/* Main Content */}
            <div className="flex-1 flex flex-col">
                {/* Header */}
                <div className="p-4 bg-white dark:bg-[#1f2c34] border-b border-gray-200 dark:border-gray-800 flex items-center justify-between">
                    <div>
                        <h1 className="text-2xl font-bold text-gray-800 dark:text-gray-100">Gerenciar Respostas Rápidas</h1>
                        <p className="text-sm text-gray-500 mt-1">
                            {filteredReplies.length} {filteredReplies.length === 1 ? 'resposta encontrada' : 'respostas encontradas'}
                        </p>
                    </div>
                    <button
                        onClick={() => {
                            resetForm();
                            setEditingReply(null);
                            setShowReplyForm(true);
                        }}
                        className="px-4 py-2 bg-primary hover:bg-primary-dark text-white rounded-lg font-bold flex items-center gap-2 transition-colors"
                    >
                        <Icon name="add" />
                        Nova Resposta
                    </button>
                </div>

                {/* Quick Replies Grid */}
                <div className="flex-1 overflow-y-auto p-6">
                    {filteredReplies.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-full text-gray-400">
                            <Icon name="inbox" size={64} className="mb-4 opacity-20" />
                            <p>Nenhuma resposta rápida nesta categoria</p>
                            <button
                                onClick={() => {
                                    resetForm();
                                    setShowReplyForm(true);
                                }}
                                className="mt-4 text-primary hover:underline font-medium"
                            >
                                Criar primeira resposta
                            </button>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                            {filteredReplies.map(reply => (
                                <div
                                    key={reply.id}
                                    className="bg-white dark:bg-[#1f2c34] border border-gray-200 dark:border-gray-700 rounded-lg p-4 hover:shadow-lg transition-shadow relative overflow-hidden"
                                >
                                    {/* Session Badge */}
                                    {reply.session_id && (
                                        <div className="absolute top-0 right-0 bg-blue-500 text-white text-[10px] px-2 py-0.5 rounded-bl-lg font-bold z-10">
                                            🤖 {sessions.find(s => s.id === reply.session_id)?.name || 'Bot Específico'}
                                        </div>
                                    )}
                                    {/* Category Badge */}
                                    <div className="flex items-center justify-between mb-3">
                                        <div
                                            className="flex items-center gap-1 px-2 py-0.5 rounded text-xs font-bold"
                                            style={{
                                                backgroundColor: `${reply.category_color}15`,
                                                color: reply.category_color
                                            }}
                                        >
                                            <Icon name={reply.category_icon || 'folder'} size={14} />
                                            <span>{reply.category_name}</span>
                                        </div>

                                        <div className="flex items-center gap-1">
                                            <Icon name="trending_up" size={14} className="text-gray-400" />
                                            <span className="text-xs text-gray-500">{reply.usage_count}x</span>
                                        </div>
                                    </div>

                                    {/* Title */}
                                    <h3 className="font-bold text-gray-800 dark:text-gray-100 mb-2 line-clamp-2">
                                        {reply.title}
                                    </h3>

                                    {/* Content Preview */}
                                    <p className="text-sm text-gray-500 dark:text-gray-400 line-clamp-3 mb-3">
                                        {reply.content}
                                    </p>

                                    {/* Variables */}
                                    {reply.variables && reply.variables.length > 0 && (
                                        <div className="flex flex-wrap gap-1 mb-3">
                                            {reply.variables.map(v => (
                                                <span
                                                    key={v}
                                                    className="px-2 py-0.5 bg-purple-50 dark:bg-purple-900/20 text-purple-600 dark:text-purple-400 text-xs rounded font-mono"
                                                >
                                                    {`{${v}}`}
                                                </span>
                                            ))}
                                        </div>
                                    )}

                                    {/* Actions */}
                                    <div className="flex items-center gap-2 pt-3 border-t border-gray-200 dark:border-gray-700">
                                        <button
                                            onClick={() => openEditForm(reply)}
                                            className="flex-1 px-3 py-1.5 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 rounded text-sm font-bold hover:bg-blue-100 dark:hover:bg-blue-900/30 transition-colors flex items-center justify-center gap-1"
                                        >
                                            <Icon name="edit" size={16} />
                                            Editar
                                        </button>
                                        <button
                                            onClick={() => handleDeleteReply(reply.id)}
                                            className="px-3 py-1.5 bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 rounded text-sm font-bold hover:bg-red-100 dark:hover:bg-red-900/30 transition-colors"
                                        >
                                            <Icon name="delete" size={16} />
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {/* Modal - Reply Form */}
            {showReplyForm && (
                <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
                    <div className="bg-white dark:bg-[#1f2c34] rounded-lg w-full max-w-2xl max-h-[90vh] overflow-y-auto">
                        <div className="p-6 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between sticky top-0 bg-white dark:bg-[#1f2c34] z-10">
                            <h2 className="text-xl font-bold text-gray-800 dark:text-gray-100">
                                {editingReply ? 'Editar Resposta Rápida' : 'Nova Resposta Rápida'}
                            </h2>
                            <button
                                onClick={() => {
                                    setShowReplyForm(false);
                                    setEditingReply(null);
                                    resetForm();
                                }}
                                className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded transition-colors"
                            >
                                <Icon name="close" />
                            </button>
                        </div>

                        <div className="p-6 space-y-4">
                            {/* Category */}
                            <div>
                                <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">
                                    Categoria *
                                </label>
                                <select
                                    value={formData.category_id}
                                    onChange={(e) => setFormData({ ...formData, category_id: parseInt(e.target.value) })}
                                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-[#0b141a] text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-primary"
                                    required
                                >
                                    <option value="">Selecione uma categoria</option>
                                    {categories.map(cat => (
                                        <option key={cat.id} value={cat.id}>
                                            {cat.name}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {/* Session / Bot Context */}
                            <div>
                                <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">
                                    Disponível em (Bot)
                                </label>
                                <select
                                    value={formData.session_id || ''}
                                    onChange={(e) => setFormData({ ...formData, session_id: e.target.value || null })}
                                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-[#0b141a] text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-primary"
                                >
                                    <option value="">🌐 Todos os Bots (Global)</option>
                                    {sessions.map(s => (
                                        <option key={s.id} value={s.id}>
                                            🤖 {s.name || s.id}
                                        </option>
                                    ))}
                                </select>
                                <p className="text-xs text-gray-500 mt-1">
                                    Selecione um bot específico ou deixe global para todos.
                                </p>
                            </div>

                            {/* Title */}
                            <div>
                                <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">
                                    Título *
                                </label>
                                <input
                                    type="text"
                                    value={formData.title}
                                    onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                                    placeholder="Ex: Saudação inicial"
                                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-[#0b141a] text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-primary"
                                    required
                                />
                            </div>

                            {/* Content */}
                            <div>
                                <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">
                                    Conteúdo da Mensagem *
                                </label>
                                <textarea
                                    value={formData.content}
                                    onChange={(e) => setFormData({ ...formData, content: e.target.value })}
                                    placeholder="Olá {nome}! Tudo bem? Sou {bot}..."
                                    rows={6}
                                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-[#0b141a] text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-primary resize-none"
                                    required
                                />
                                <p className="text-xs text-gray-500 mt-1">
                                    Use variáveis como: {'{nome}'}, {'{hora}'}, {'{data}'}, {'{bot}'}, {'{telefone}'}
                                </p>
                            </div>

                            {/* File Upload (DISABLED FOR NOW) 
                            <div>
                                <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">
                                    Anexar Mídia (Opcional)
                                </label>
                                <div className="border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-lg p-4 text-center hover:bg-gray-50 dark:hover:bg-[#0b141a] transition-colors relative">
                                    <input
                                        type="file"
                                        onChange={(e) => {
                                            if (e.target.files && e.target.files[0]) {
                                                setSelectedFile(e.target.files[0]);
                                            }
                                        }}
                                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                                    />
                                    <div className="flex flex-col items-center justify-center gap-2">
                                        <Icon name={selectedFile ? 'check_circle' : 'cloud_upload'} className={selectedFile ? 'text-green-500' : 'text-gray-400'} size={32} />
                                        <p className="text-sm text-gray-600 dark:text-gray-400 font-medium">
                                            {selectedFile ? selectedFile.name : 'Clique ou arraste um arquivo'}
                                        </p>
                                        <p className="text-xs text-gray-400">
                                            Imagens, Vídeos, Áudios ou Documentos
                                        </p>
                                    </div>
                                    {selectedFile && (
                                        <button
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setSelectedFile(null);
                                            }}
                                            className="absolute top-2 right-2 p-1 bg-gray-200 dark:bg-gray-700 rounded-full hover:bg-red-100 hover:text-red-500 transition-colors z-10"
                                        >
                                            <Icon name="close" size={16} />
                                        </button>
                                    )}
                                </div>
                            </div>
                            */}

                            {/* Actions */}
                            <div className="flex items-center gap-3 pt-4">
                                <button
                                    onClick={() => {
                                        setShowReplyForm(false);
                                        setEditingReply(null);
                                        resetForm();
                                    }}
                                    className="flex-1 px-4 py-2 bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-lg font-bold hover:bg-gray-300 dark:hover:bg-gray-600 transition-colors"
                                >
                                    Cancelar
                                </button>
                                <button
                                    onClick={editingReply ? handleUpdateReply : handleCreateReply}
                                    disabled={!formData.category_id || !formData.title || !formData.content}
                                    className="flex-1 px-4 py-2 bg-primary hover:bg-primary-dark text-white rounded-lg font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                    {editingReply ? 'Atualizar' : 'Criar'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )
            }

            {/* Modal - Category Form */}
            {
                showCategoryForm && (
                    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
                        <div className="bg-white dark:bg-[#1f2c34] rounded-lg w-full max-w-md">
                            <div className="p-6 border-b border-gray-200 dark:border-gray-800 flex items-center justify-between">
                                <h2 className="text-xl font-bold text-gray-800 dark:text-gray-100">Nova Categoria</h2>
                                <button
                                    onClick={() => setShowCategoryForm(false)}
                                    className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded transition-colors"
                                >
                                    <Icon name="close" />
                                </button>
                            </div>

                            <div className="p-6 space-y-4">
                                <div>
                                    <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">
                                        Nome *
                                    </label>
                                    <input
                                        type="text"
                                        value={categoryFormData.name}
                                        onChange={(e) => setCategoryFormData({ ...categoryFormData, name: e.target.value })}
                                        placeholder="Ex: Promoções"
                                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-[#0b141a] text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-primary"
                                        required
                                    />
                                </div>

                                <div>
                                    <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">
                                        Ícone (Material Icons)
                                    </label>
                                    <input
                                        type="text"
                                        value={categoryFormData.icon}
                                        onChange={(e) => setCategoryFormData({ ...categoryFormData, icon: e.target.value })}
                                        placeholder="Ex: local_offer"
                                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-[#0b141a] text-gray-800 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-primary"
                                    />
                                </div>

                                <div>
                                    <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">
                                        Cor
                                    </label>
                                    <input
                                        type="color"
                                        value={categoryFormData.color}
                                        onChange={(e) => setCategoryFormData({ ...categoryFormData, color: e.target.value })}
                                        className="w-full h-10 rounded-lg border border-gray-300 dark:border-gray-600"
                                    />
                                </div>

                                <div className="flex items-center gap-3 pt-4">
                                    <button
                                        onClick={() => setShowCategoryForm(false)}
                                        className="flex-1 px-4 py-2 bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-lg font-bold hover:bg-gray-300 dark:hover:bg-gray-600 transition-colors"
                                    >
                                        Cancelar
                                    </button>
                                    <button
                                        onClick={handleCreateCategory}
                                        disabled={!categoryFormData.name}
                                        className="flex-1 px-4 py-2 bg-primary hover:bg-primary-dark text-white rounded-lg font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                    >
                                        Criar Categoria
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                )
            }
        </div >
    );
};
