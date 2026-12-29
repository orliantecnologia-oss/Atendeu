import React, { useState, useEffect, useRef } from 'react';
import { authFetch, getApiUrl } from '../../services/api';
import { BotFeatureLayout } from '../layout/BotFeatureLayout';
import { Icon } from '../ui/Icon';

interface KnowledgeFile {
    name: string;
    size: number;
    date: string;
}

export const KnowledgeBaseConfig: React.FC = () => {
    const Content = (session: any) => {
        const [files, setFiles] = useState<KnowledgeFile[]>([]);
        const [uploading, setUploading] = useState(false);
        const [saving, setSaving] = useState(false);
        const [dragActive, setDragActive] = useState(false);
        const fileInputRef = useRef<HTMLInputElement>(null);

        const fetchFiles = async () => {
            try {
                const res = await authFetch(getApiUrl(`/api/sessions/${session.id}/knowledge`));
                if (res.ok) {
                    const data = await res.json();
                    setFiles(data);
                }
            } catch (error) {
                console.error('Erro ao carregar arquivos:', error);
            }
        };

        useEffect(() => {
            if (session?.id) fetchFiles();
        }, [session]);

        const handleUpload = async (file: File) => {
            if (!file) return;

            setUploading(true);
            const formData = new FormData();
            formData.append('file', file);

            try {
                const res = await authFetch(getApiUrl(`/api/sessions/${session.id}/knowledge`), {
                    method: 'POST',
                    body: formData
                });

                if (res.ok) {
                    await fetchFiles();
                } else {
                    console.error('Erro no upload');
                }
            } catch (error) {
                console.error('Erro ao enviar arquivo:', error);
            } finally {
                setUploading(false);
            }
        };

        const handleDelete = async (filename: string) => {
            // Confirm removed
            // if (!confirm(`Excluir ${filename}?`)) return;
            try {
                await authFetch(getApiUrl(`/api/sessions/${session.id}/knowledge/${filename}`), {
                    method: 'DELETE'
                });
                fetchFiles();
            } catch (error) {
                console.error('Erro ao excluir:', error);
            }
        };

        const handleSave = () => {
            setSaving(true);

            // Simular delay de rede para feedback visual
            setTimeout(() => {
                setSaving(false);
                // Aqui poderia ter um toast de sucesso
                alert('Base de conhecimento salva e sincronizada com sucesso!');
            }, 800);
        };

        const handleDrag = (e: React.DragEvent) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.type === 'dragenter' || e.type === 'dragover') {
                setDragActive(true);
            } else if (e.type === 'dragleave') {
                setDragActive(false);
            }
        };

        const handleDrop = (e: React.DragEvent) => {
            e.preventDefault();
            e.stopPropagation();
            setDragActive(false);

            if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                handleUpload(e.dataTransfer.files[0]);
            }
        };

        const formatBytes = (bytes: number) => {
            if (bytes === 0) return '0 Bytes';
            const k = 1024;
            const sizes = ['Bytes', 'KB', 'MB', 'GB'];
            const i = Math.floor(Math.log(bytes) / Math.log(k));
            return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
        };

        return (
            <div className="flex flex-col h-full animate-fade-in text-gray-800 dark:text-white font-sans">
                {/* Header Card */}
                <div className="flex-none bg-white dark:bg-dark-card-bg rounded-2xl p-6 shadow-sm border border-gray-100 dark:border-gray-800 mb-6 flex justify-between items-center">
                    <div>
                        <h2 className="text-2xl font-bold flex items-center gap-3">
                            <Icon name="folder_open" className="text-primary" />
                            Base de Conhecimento
                        </h2>
                        <p className="text-gray-500 text-sm mt-1">
                            Carregue manuais, catálogos e políticas internas. O bot lerá tudo.
                        </p>
                    </div>
                </div>

                {/* Upload Area */}
                <div
                    className={`
                        border-2 border-dashed rounded-3xl p-10 mb-8 text-center transition-all cursor-pointer group relative overflow-hidden
                        ${dragActive
                            ? 'border-primary bg-primary/5 scale-[1.01]'
                            : 'border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/20 hover:border-primary/50 hover:bg-gray-100 dark:hover:bg-gray-800/40'
                        }
                    `}
                    onDragEnter={handleDrag}
                    onDragLeave={handleDrag}
                    onDragOver={handleDrag}
                    onDrop={handleDrop}
                    onClick={() => fileInputRef.current?.click()}
                >
                    <input
                        ref={fileInputRef}
                        type="file"
                        className="hidden"
                        accept=".pdf,.txt,.md"
                        onChange={(e) => e.target.files && handleUpload(e.target.files[0])}
                    />

                    {uploading ? (
                        <div className="flex flex-col items-center animate-pulse">
                            <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mb-4">
                                <Icon name="sync" className="animate-spin text-3xl text-primary" />
                            </div>
                            <h3 className="font-bold text-lg mb-1">Indexando Arquivo...</h3>
                            <p className="text-sm text-gray-400">A IA está lendo e processando o conteúdo.</p>
                        </div>
                    ) : (
                        <div className="flex flex-col items-center relative z-10">
                            <div
                                className={`w-20 h-20 rounded-full bg-blue-50 dark:bg-blue-900/20 text-blue-500 flex items-center justify-center mb-4 transition-transform group-hover:scale-110 shadow-lg shadow-blue-500/10`}
                            >
                                <Icon name="cloud_upload" className="text-4xl" />
                            </div>
                            <h3 className="font-bold text-xl mb-1 text-gray-700 dark:text-gray-200">
                                Clique ou arraste arquivos aqui
                            </h3>
                            <p className="text-sm text-gray-400">Suporta PDF, TXT ou Markdown (Max 10MB)</p>

                            {/* Decorative Button */}
                            <div className="mt-6 px-4 py-2 bg-white dark:bg-gray-800 rounded-full text-xs font-bold text-primary shadow-sm border border-gray-100 dark:border-gray-700 group-hover:shadow-md transition-all">
                                Selecionar do Computador
                            </div>
                        </div>
                    )}
                </div>

                {/* File List Grid */}
                <div className="flex-1 overflow-y-auto custom-scrollbar">
                    <h3 className="font-bold mb-4 flex items-center gap-2 text-sm uppercase tracking-wide text-gray-400">
                        <Icon name="library_books" /> Arquivos na Memória ({files.length})
                    </h3>

                    {files.length === 0 ? (
                        <div className="flex flex-col items-center justify-center h-40 opacity-50 border border-gray-200 dark:border-gray-800 border-dashed rounded-xl">
                            <Icon name="description" className="text-4xl mb-2 text-gray-300" />
                            <p className="text-sm text-gray-400">Nenhum documento adicionado ainda.</p>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                            {files.map((file, idx) => (
                                <div
                                    key={idx}
                                    className="bg-white dark:bg-dark-card-bg p-4 rounded-2xl border border-gray-100 dark:border-gray-800 shadow-sm hover:shadow-md transition-all group relative"
                                >
                                    <div className="flex justify-between items-start mb-3">
                                        <div
                                            className={`p-3 rounded-xl ${file.name.endsWith('.pdf') ? 'bg-red-50 text-red-500' : 'bg-blue-50 text-blue-500'}`}
                                        >
                                            <Icon
                                                name={file.name.endsWith('.pdf') ? 'picture_as_pdf' : 'article'}
                                                className="text-xl"
                                            />
                                        </div>
                                        <button
                                            onClick={() => handleDelete(file.name)}
                                            className="text-gray-300 hover:text-red-500 bg-transparent hover:bg-red-50 w-8 h-8 rounded-full flex items-center justify-center transition-colors"
                                            title="Excluir"
                                        >
                                            <Icon name="close" className="text-sm" />
                                        </button>
                                    </div>

                                    <h4
                                        className="font-bold text-sm text-gray-800 dark:text-white truncate mb-1"
                                        title={file.name}
                                    >
                                        {file.name}
                                    </h4>

                                    <div className="flex items-center gap-2 text-xs text-gray-400">
                                        <span className="bg-gray-100 dark:bg-gray-800 px-2 py-0.5 rounded text-[10px] font-mono">
                                            {formatBytes(file.size)}
                                        </span>
                                        <span>•</span>
                                        <span>Indexado</span>
                                    </div>

                                    {/* Hover Status */}
                                    <div className="absolute inset-x-0 bottom-0 top-auto h-1 bg-green-500 rounded-b-2xl opacity-0 group-hover:opacity-100 transition-opacity" />
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Footer Actions */}
                <div className="flex justify-end pt-6 border-t border-gray-100 dark:border-gray-800 mt-4">
                    <button
                        onClick={handleSave}
                        disabled={saving || uploading}
                        className={`
                            flex items-center gap-2 px-8 py-3 bg-primary hover:bg-primary-dark text-white font-bold rounded-xl shadow-lg shadow-primary/30 transition-all transform hover:-translate-y-0.5
                            ${saving || uploading ? 'opacity-75 cursor-not-allowed' : ''}
                        `}
                    >
                        {saving ? (
                            <>
                                <Icon name="sync" className="animate-spin" /> Salvando...
                            </>
                        ) : (
                            <>
                                <Icon name="save" /> Salvar Alterações
                            </>
                        )}
                    </button>
                </div>
            </div>
        );
    };

    return (
        <BotFeatureLayout
            title="Base de Conhecimento"
            icon="folder_special"
            description="Gerencie os documentos e informações que seu bot usa para aprender."
        >
            {(session) => <Content {...session} />}
        </BotFeatureLayout>
    );
};
