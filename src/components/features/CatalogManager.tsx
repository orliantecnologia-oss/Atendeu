import React, { useState, useEffect } from 'react';
import { authFetch, getApiUrl } from '../../services/api';
import { Icon } from '../ui/Icon';
import { useSocket } from '../../hooks/useSocket';
import { useToast } from '../../contexts/ToastContext';
import { copyToClipboard } from '../../utils/clipboard';

interface Category {
    id: string;
    name: string;
    icon: string;
    display_order: number;
    is_active: number;
}

interface Product {
    id: string;
    category_id: string;
    name: string;
    description: string;
    price: number;
    image_url: string;
    is_available: number;
    variations?: Variation[];
}

interface Variation {
    id: string;
    product_id: string;
    name: string;
    price_modifier: number;
    is_available: number;
}

export const CatalogManager: React.FC = () => {
    const { showToast } = useToast();
    const [sessions, setSessions] = useState<any[]>([]);
    const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
    const [categories, setCategories] = useState<Category[]>([]);
    const [products, setProducts] = useState<Product[]>([]);
    const [loading, setLoading] = useState(true);

    // Modal States
    const [isCatModalOpen, setIsCatModalOpen] = useState(false);
    const [isProdModalOpen, setIsProdModalOpen] = useState(false);
    const [editingCategory, setEditingCategory] = useState<Category | null>(null);
    const [editingProduct, setEditingProduct] = useState<Product | null>(null);

    // Form States
    const [catForm, setCatForm] = useState({ name: '', icon: 'category' });
    const [prodForm, setProdForm] = useState({
        name: '', description: '', price: '', category_id: '', image_url: ''
    });

    useEffect(() => {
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
                if (activeSessionId === sessionId) {
                    setActiveSessionId(null);
                }
            }
        }
    });

    useEffect(() => {
        if (activeSessionId) {
            fetchCatalogData();
        }
    }, [activeSessionId]);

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

    const fetchCatalogData = async () => {
        if (!activeSessionId) return;
        setLoading(true);
        try {
            const [catsRes, prodsRes] = await Promise.all([
                authFetch(getApiUrl(`/api/${activeSessionId}/catalog/categories`)),
                authFetch(getApiUrl(`/api/${activeSessionId}/catalog/products`))
            ]);
            setCategories(await catsRes.json());
            setProducts(await prodsRes.json());
        } catch (err) {
            console.error(err);
        } finally {
            setLoading(false);
        }
    };

    const handleSaveCategory = async () => {
        if (!activeSessionId) return;
        const url = editingCategory
            ? getApiUrl(`/api/${activeSessionId}/catalog/categories/${editingCategory.id}`)
            : getApiUrl(`/api/${activeSessionId}/catalog/categories`);

        const method = editingCategory ? 'PUT' : 'POST';

        await authFetch(url, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(catForm)
        });

        setIsCatModalOpen(false);
        fetchCatalogData();
    };

    const handleSaveProduct = async () => {
        if (!activeSessionId) return;
        const url = editingProduct
            ? getApiUrl(`/api/${activeSessionId}/catalog/products/${editingProduct.id}`)
            : getApiUrl(`/api/${activeSessionId}/catalog/products`);

        const method = editingProduct ? 'PUT' : 'POST';

        await authFetch(url, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                ...prodForm,
                price: parseFloat(prodForm.price)
            })
        });

        setIsProdModalOpen(false);
        fetchCatalogData();
    };

    const handleDeleteProduct = async (id: string) => {
        if (!confirm('Tem certeza?')) return;
        await authFetch(getApiUrl(`/api/${activeSessionId}/catalog/products/${id}`), { method: 'DELETE' });
        fetchCatalogData();
    };

    const handleDeleteCategory = async (id: string) => {
        if (!confirm('Isso removerá a categoria. Produtos ficarão sem categoria. Continuar?')) return;
        await authFetch(getApiUrl(`/api/${activeSessionId}/catalog/categories/${id}`), { method: 'DELETE' });
        fetchCatalogData();
    };

    const handleShareCatalog = async () => {
        const session = sessions.find(s => s.id === activeSessionId);
        const botNumber = session?.status?.user?.id?.split(':')[0]?.split('@')[0];

        if (!botNumber) {
            showToast('Número do bot não identificado. Aguarde a conexão.', 'error');
            return;
        }

        const link = `https://wa.me/${botNumber}?text=ver+catalogo`;
        const success = await copyToClipboard(link);
        if (success) showToast('Link do catálogo copiado!', 'success');
        else showToast('Erro ao copiar link (permissão bloqueada)', 'error');
    };

    const handleShareProduct = async (product: Product) => {
        const session = sessions.find(s => s.id === activeSessionId);
        const botNumber = session?.status?.user?.id?.split(':')[0]?.split('@')[0];

        if (!botNumber) {
            showToast('Número do bot não identificado. Aguarde a conexão.', 'error');
            return;
        }

        const text = `Olá! Gostaria de consultar/pedir do cardápio o seguinte produto:\n\n*${product.name}*\nPreço: R$ ${product.price.toFixed(2)}\n\n${product.description ? product.description : ''}`;
        const link = `https://wa.me/${botNumber}?text=${encodeURIComponent(text)}`;

        const success = await copyToClipboard(link);
        if (success) showToast(`Link do produto "${product.name}" copiado!`, 'success');
        else showToast('Erro ao copiar link do produto', 'error');
    };

    const openCatModal = (cat?: Category) => {
        setEditingCategory(cat || null);
        setCatForm(cat ? { name: cat.name, icon: cat.icon } : { name: '', icon: 'category' });
        setIsCatModalOpen(true);
    };

    const openProdModal = (prod?: Product) => {
        setEditingProduct(prod || null);
        setProdForm(prod ? {
            name: prod.name,
            description: prod.description,
            price: prod.price.toString(),
            category_id: prod.category_id || '',
            image_url: prod.image_url || ''
        } : {
            name: '', description: '', price: '', category_id: categories[0]?.id || '', image_url: ''
        });
        setIsProdModalOpen(true);
    };

    if (sessions.length === 0) return <div className="p-8 text-center text-gray-400">Nenhuma conexão encontrada. Conecte um WhatsApp primeiro.</div>;
    if (!activeSessionId) return <div className="p-8 text-center text-gray-400">Selecione uma conexão para gerenciar o catálogo.</div>;

    const productsByCategory = categories.reduce((acc, cat) => {
        acc[cat.id] = products.filter(p => p.category_id === cat.id);
        return acc;
    }, {} as Record<string, Product[]>);

    const uncategorizedProducts = products.filter(p => !p.category_id);

    return (
        <div className="flex h-full flex-col bg-[#f8fafc] dark:bg-[#0b1120] -m-4 sm:-m-6">
            {/* HEADER */}
            <div className="flex items-center justify-between px-8 py-5 bg-white/80 dark:bg-[#1e293b]/80 backdrop-blur-md border-b border-gray-200 dark:border-gray-800 sticky top-0 z-10">
                <div className="flex items-center gap-4">
                    <div className="bg-emerald-100 dark:bg-emerald-900/30 p-3 rounded-2xl text-emerald-600 shadow-sm">
                        <Icon name="storefront" size={28} />
                    </div>
                    <div>
                        <h1 className="text-2xl font-bold text-gray-800 dark:text-white tracking-tight">Catálogo Digital</h1>
                        <p className="text-sm text-gray-500 font-medium">Produtos • Categorias • Vendas</p>
                    </div>
                </div>

                <div className="flex items-center gap-4">
                    <div className="relative group">
                        <select
                            value={activeSessionId}
                            onChange={e => setActiveSessionId(e.target.value)}
                            className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl px-4 py-2.5 text-sm font-medium focus:ring-2 focus:ring-emerald-500 outline-none appearance-none pr-10 cursor-pointer shadow-sm hover:border-emerald-300 transition-colors"
                        >
                            {sessions.map(s => <option key={s.id} value={s.id}>{s.name || s.id}</option>)}
                        </select>
                        <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-gray-400">
                            <Icon name="expand_more" size={18} />
                        </div>
                    </div>

                    <button
                        onClick={handleShareCatalog}
                        className="p-2.5 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-700 transition shadow-sm"
                        title="Copiar Link do Catálogo"
                    >
                        <Icon name="share" size={20} />
                    </button>

                    <button
                        onClick={() => openCatModal()}
                        className="px-4 py-2.5 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 rounded-xl hover:bg-gray-50 dark:hover:bg-gray-700 transition font-bold text-sm shadow-sm"
                    >
                        Nova Categoria
                    </button>

                    <button
                        onClick={() => openProdModal()}
                        className="flex items-center gap-2 px-5 py-2.5 bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-500/20 font-bold text-sm transform active:scale-95"
                    >
                        <Icon name="add_shopping_cart" /> Novo Produto
                    </button>
                </div>
            </div>

            {/* CONTENT */}
            <div className="flex-1 overflow-y-auto p-8 custom-scrollbar">
                {loading ? (
                    <div className="flex justify-center items-center h-40">
                        <Icon name="sync" className="animate-spin text-gray-400" size={32} />
                    </div>
                ) : (
                    <div className="space-y-10 max-w-6xl mx-auto">
                        {categories.map(cat => (
                            <div key={cat.id} className="animate-fade-in-up">
                                <div className="flex justify-between items-center mb-4 px-2">
                                    <h3 className="font-bold text-xl text-gray-800 dark:text-white flex items-center gap-3">
                                        <div className="w-8 h-8 rounded-full bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center text-emerald-600">
                                            <Icon name={cat.icon} size={18} />
                                        </div>
                                        {cat.name}
                                    </h3>
                                    <div className="flex gap-2">
                                        <button onClick={() => openCatModal(cat)} className="text-gray-400 hover:text-blue-500 transition"><Icon name="edit" size={18} /></button>
                                        <button onClick={() => handleDeleteCategory(cat.id)} className="text-gray-400 hover:text-red-500 transition"><Icon name="delete" size={18} /></button>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-6">
                                    {productsByCategory[cat.id]?.map(prod => (
                                        <ProductCard
                                            key={prod.id}
                                            product={prod}
                                            onEdit={() => openProdModal(prod)}
                                            onDelete={() => handleDeleteProduct(prod.id)}
                                            onShare={() => handleShareProduct(prod)}
                                        />
                                    ))}
                                </div>
                            </div>
                        ))}

                        {uncategorizedProducts.length > 0 && (
                            <div className="animate-fade-in-up">
                                <div className="flex mb-4 px-2">
                                    <h3 className="font-bold text-xl text-gray-800 dark:text-white flex items-center gap-3">
                                        <div className="w-8 h-8 rounded-full bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-gray-500">
                                            <Icon name="inventory_2" size={18} />
                                        </div>
                                        Outros
                                    </h3>
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-6">
                                    {uncategorizedProducts.map(prod => (
                                        <ProductCard
                                            key={prod.id}
                                            product={prod}
                                            onEdit={() => openProdModal(prod)}
                                            onDelete={() => handleDeleteProduct(prod.id)}
                                            onShare={() => handleShareProduct(prod)}
                                        />
                                    ))}
                                </div>
                            </div>
                        )}

                        {products.length === 0 && (
                            <div className="text-center py-20 bg-white dark:bg-[#1e293b] rounded-3xl border border-dashed border-gray-200 dark:border-gray-700">
                                <div className="w-20 h-20 bg-gray-50 dark:bg-gray-800 rounded-full flex items-center justify-center mx-auto mb-6">
                                    <Icon name="storefront" size={40} className="text-gray-300 dark:text-gray-600" />
                                </div>
                                <h3 className="text-2xl font-bold text-gray-800 dark:text-white mb-2">Seu catálogo está vazio</h3>
                                <p className="text-gray-500 max-w-md mx-auto mb-8">Adicione categorias e produtos para seus clientes começarem a fazer pedidos automáticos.</p>
                                <button
                                    onClick={() => openProdModal()}
                                    className="px-6 py-3 bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 transition font-bold shadow-lg shadow-emerald-600/20"
                                >
                                    Adicionar Primeiro Produto
                                </button>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* MODALS UNCHANGED VISUALLY BUT INCLUDED FOR COMPLETENESS */}
            {isCatModalOpen && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-fade-in">
                    <div className="bg-white dark:bg-[#1e293b] rounded-2xl shadow-2xl w-full max-w-md p-6">
                        <h2 className="text-xl font-bold mb-4 dark:text-white">{editingCategory ? 'Editar Categoria' : 'Nova Categoria'}</h2>
                        <input
                            className="w-full mb-3 p-3 bg-gray-50 dark:bg-gray-900 border rounded-xl dark:border-gray-700 outline-none focus:ring-2 focus:ring-emerald-500 text-gray-900 dark:text-white"
                            placeholder="Nome da Categoria"
                            value={catForm.name}
                            onChange={e => setCatForm({ ...catForm, name: e.target.value })}
                        />
                        <div className="grid grid-cols-4 gap-2 mb-6">
                            {['category', 'local_dining', 'local_bar', 'local_pizza', 'lunch_dining', 'bakery_dining', 'icecream', 'restaurant'].map(icon => (
                                <button
                                    key={icon}
                                    onClick={() => setCatForm({ ...catForm, icon })}
                                    className={`p-2 rounded-lg border ${catForm.icon === icon ? 'bg-emerald-100 border-emerald-500 text-emerald-600' : 'border-gray-200 dark:border-gray-700'}`}
                                >
                                    <Icon name={icon} />
                                </button>
                            ))}
                        </div>
                        <div className="flex justify-end gap-2">
                            <button onClick={() => setIsCatModalOpen(false)} className="px-4 py-2 text-gray-500 hover:bg-gray-100 rounded-lg">Cancelar</button>
                            <button onClick={handleSaveCategory} className="px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 font-bold">Salvar</button>
                        </div>
                    </div>
                </div>
            )}

            {isProdModalOpen && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 animate-fade-in">
                    <div className="bg-white dark:bg-[#1e293b] rounded-2xl shadow-2xl w-full max-w-lg p-6">
                        <h2 className="text-xl font-bold mb-4 dark:text-white">{editingProduct ? 'Editar Produto' : 'Novo Produto'}</h2>
                        <div className="space-y-3">
                            <input
                                className="w-full p-3 bg-gray-50 dark:bg-gray-900 border rounded-xl dark:border-gray-700 outline-none focus:ring-2 focus:ring-emerald-500 text-gray-900 dark:text-white"
                                placeholder="Nome do Produto"
                                value={prodForm.name}
                                onChange={e => setProdForm({ ...prodForm, name: e.target.value })}
                            />
                            <div className="flex gap-3">
                                <input
                                    className="flex-1 p-3 bg-gray-50 dark:bg-gray-900 border rounded-xl dark:border-gray-700 outline-none focus:ring-2 focus:ring-emerald-500 text-gray-900 dark:text-white"
                                    placeholder="Preço (R$)"
                                    type="number"
                                    step="0.01"
                                    value={prodForm.price}
                                    onChange={e => setProdForm({ ...prodForm, price: e.target.value })}
                                />
                                <select
                                    className="flex-1 p-3 bg-gray-50 dark:bg-gray-900 border rounded-xl dark:border-gray-700 outline-none focus:ring-2 focus:ring-emerald-500 text-gray-900 dark:text-white"
                                    value={prodForm.category_id}
                                    onChange={e => setProdForm({ ...prodForm, category_id: e.target.value })}
                                >
                                    <option value="">Sem Categoria</option>
                                    {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                                </select>
                            </div>
                            <textarea
                                className="w-full p-3 bg-gray-50 dark:bg-gray-900 border rounded-xl dark:border-gray-700 outline-none focus:ring-2 focus:ring-emerald-500 resize-none h-24 text-gray-900 dark:text-white"
                                placeholder="Descrição do produto..."
                                value={prodForm.description}
                                onChange={e => setProdForm({ ...prodForm, description: e.target.value })}
                            />
                            <div className="border-2 border-dashed border-gray-200 dark:border-gray-700 rounded-xl p-4 text-center hover:bg-gray-50 dark:hover:bg-gray-800/50 transition">
                                {prodForm.image_url ? (
                                    <div className="relative w-full h-40 rounded-lg overflow-hidden mb-3 group">
                                        <img src={prodForm.image_url} alt="Preview" className="w-full h-full object-cover" />
                                        <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition">
                                            <button
                                                onClick={() => setProdForm({ ...prodForm, image_url: '' })}
                                                className="p-2 bg-red-500 text-white rounded-full hover:bg-red-600"
                                            >
                                                <Icon name="delete" />
                                            </button>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="flex flex-col items-center justify-center py-4 text-gray-400">
                                        <Icon name="cloud_upload" size={48} className="mb-2 text-gray-300" />
                                        <p className="text-sm font-medium">Clique para fazer upload da imagem</p>
                                    </div>
                                )}
                                <input
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    id="prod-image-upload"
                                    onChange={async (e) => {
                                        const file = e.target.files?.[0];
                                        if (!file) return;
                                        const formData = new FormData();
                                        formData.append('file', file);
                                        try {
                                            const res = await authFetch(getApiUrl('/api/upload/image'), { method: 'POST', body: formData });
                                            const data = await res.json();
                                            if (data.url) setProdForm({ ...prodForm, image_url: data.url });
                                        } catch (err) { alert('Erro ao enviar'); }
                                    }}
                                />
                                {!prodForm.image_url && (
                                    <label htmlFor="prod-image-upload" className="mt-2 inline-block px-4 py-2 bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 rounded-lg cursor-pointer hover:bg-gray-200 dark:hover:bg-gray-700 text-sm font-medium">Selecionar Arquivo</label>
                                )}
                            </div>
                        </div>
                        <div className="flex justify-end gap-2 mt-6">
                            <button onClick={() => setIsProdModalOpen(false)} className="px-4 py-2 text-gray-500 hover:bg-gray-100 rounded-lg">Cancelar</button>
                            <button onClick={handleSaveProduct} className="px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 font-bold">Salvar</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

// IMPROVED PRODUCT CARD
const ProductCard: React.FC<{ product: Product, onEdit: () => void, onDelete: () => void, onShare: () => void }> = ({ product, onEdit, onDelete, onShare }) => (
    <div className="group bg-white dark:bg-[#1e293b] rounded-2xl shadow-sm border border-gray-100 dark:border-gray-800 overflow-hidden hover:shadow-xl hover:translate-y-[-2px] transition-all duration-300">
        <div className="aspect-square relative overflow-hidden bg-gray-100 dark:bg-gray-900">
            {product.image_url ? (
                <img src={product.image_url} alt={product.name} className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110" />
            ) : (
                <div className="w-full h-full flex items-center justify-center text-gray-300">
                    <Icon name="image" size={48} />
                </div>
            )}

            {/* Overlay Actions */}
            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2 backdrop-blur-[2px]">
                <button
                    onClick={onShare}
                    className="p-3 bg-white text-gray-800 rounded-full hover:bg-blue-50 hover:text-blue-600 transition shadow-lg transform hover:scale-110"
                    title="Copiar Link de Pedido"
                >
                    <Icon name="share" size={20} />
                </button>
                <button
                    onClick={onEdit}
                    className="p-3 bg-white text-gray-800 rounded-full hover:bg-emerald-50 hover:text-emerald-600 transition shadow-lg transform hover:scale-110"
                    title="Editar Produto"
                >
                    <Icon name="edit" size={20} />
                </button>
                <button
                    onClick={onDelete}
                    className="p-3 bg-white text-gray-800 rounded-full hover:bg-red-50 hover:text-red-600 transition shadow-lg transform hover:scale-110"
                    title="Excluir Produto"
                >
                    <Icon name="delete" size={20} />
                </button>
            </div>

            <div className="absolute top-2 right-2 bg-white/90 dark:bg-gray-800/90 backdrop-blur px-3 py-1 rounded-full text-xs font-bold text-gray-700 dark:text-white shadow-sm">
                R$ {product.price.toFixed(2)}
            </div>
        </div>

        <div className="p-4">
            <h4 className="font-bold text-gray-800 dark:text-white mb-1 truncate text-lg group-hover:text-emerald-600 transition-colors">{product.name}</h4>
            <p className="text-sm text-gray-500 line-clamp-2 h-10 leading-relaxed">{product.description || 'Sem descrição.'}</p>
        </div>
    </div>
);
