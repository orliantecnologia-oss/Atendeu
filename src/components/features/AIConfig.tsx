import React, { useState, useEffect } from 'react';
import { SessionSelector } from '../common/SessionSelector';
import { Icon } from '../ui/Icon';
import { useSocket } from '../../hooks/useSocket';

export const AIConfig: React.FC = () => {
    const [selectedSession, setSelectedSession] = useState<any>(null);
    const [formData, setFormData] = useState({
        apiKey: '',
        systemPrompt: '',
        active: true
    });
    const [saving, setSaving] = useState(false);
    const { emit } = useSocket();

    useEffect(() => {
        if (selectedSession) {
            setFormData({
                apiKey: selectedSession.config?.apiKey || '',
                systemPrompt: selectedSession.config?.systemPrompt || '',
                active: selectedSession.config?.active ?? true
            });
        }
    }, [selectedSession]);

    const handleSave = () => {
        if (!selectedSession) return;

        setSaving(true);
        const updatedConfig = {
            ...selectedSession.config,
            apiKey: formData.apiKey,
            systemPrompt: formData.systemPrompt,
            active: formData.active,
            provider: 'openrouter', // Force standard
            model: 'deepseek/deepseek-r1-0528:free' // Force standard
        };

        emit('updateConfig', {
            sessionId: selectedSession.id,
            config: updatedConfig
        });

        // Simulate success feedback
        setTimeout(() => {
            setSaving(false);
            // Optional toast here
        }, 1000);
    };

    return (
        <div className="max-w-4xl mx-auto space-y-6 animate-fade-in">
            <header className="mb-8">
                <h2 className="text-2xl font-bold text-text-color dark:text-dark-text-color flex items-center gap-3">
                    <div className="p-2 rounded-lg bg-primary/10 text-primary">
                        <Icon name="psychology" />
                    </div>
                    Inteligência Artificial (Cérebro)
                </h2>
                <p className="text-text-secondary dark:text-dark-text-secondary mt-1">
                    Configure a personalidade e o conhecimento da IA para cada bot.
                </p>
            </header>

            {/* SELETOR DE SESSÃO (PADRÃO MULT BOT) */}
            <SessionSelector
                onSelect={setSelectedSession}
                selectedId={selectedSession?.id}
                label="Selecione qual Bot deseja configurar:"
            />

            {selectedSession ? (
                <div className="space-y-6">
                    {/* CARD STATUS */}
                    <div className="bg-card-bg dark:bg-dark-card-bg rounded-xl border border-border-color dark:border-dark-border-color p-6 shadow-sm">
                        <div className="flex items-center justify-between mb-4">
                            <h3 className="text-lg font-semibold text-text-color dark:text-dark-text-color">
                                Status da IA
                            </h3>
                            <label className="relative inline-flex items-center cursor-pointer">
                                <input
                                    type="checkbox"
                                    className="sr-only peer"
                                    checked={formData.active}
                                    onChange={(e) => setFormData({ ...formData, active: e.target.checked })}
                                />
                                <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-primary/20 dark:peer-focus:ring-primary/20 rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all dark:border-gray-600 peer-checked:bg-primary"></div>
                                <span className="ml-3 text-sm font-medium text-text-color dark:text-dark-text-color">
                                    {formData.active ? 'IA Ativada' : 'IA Desativada'}
                                </span>
                            </label>
                        </div>
                        <p className="text-sm text-text-secondary">
                            Quando desativada, o bot não responderá automaticamente neste número.
                        </p>
                    </div>

                    {/* CARD CONHECIMENTO */}
                    <div className="bg-card-bg dark:bg-dark-card-bg rounded-xl border border-border-color dark:border-dark-border-color p-6 shadow-sm">
                        <h3 className="text-lg font-semibold text-text-color dark:text-dark-text-color mb-4 flex items-center gap-2">
                            <Icon name="description" className="text-primary" />
                            Personalidade & Instruções
                        </h3>

                        <div className="space-y-4">
                            <div>
                                <label className="block text-sm font-medium text-text-secondary dark:text-dark-text-secondary mb-1">
                                    System Prompt (Instruções Principais)
                                </label>
                                <textarea
                                    value={formData.systemPrompt}
                                    onChange={(e) => setFormData({ ...formData, systemPrompt: e.target.value })}
                                    rows={10}
                                    className="w-full bg-secondary dark:bg-dark-secondary border border-border-color dark:border-dark-border-color rounded-lg px-4 py-3 text-sm focus:ring-2 focus:ring-primary outline-none transition-all scrollbar-thin"
                                    placeholder="Ex: Você é um vendedor da loja X. Responda curto e educado..."
                                />
                                <p className="text-xs text-text-secondary mt-1">
                                    Dica: Use instruções claras. Evite textos muito longos para não confundir a IA.
                                </p>
                            </div>
                        </div>
                    </div>

                    {/* CARD CONEXÃO API */}
                    <div className="bg-card-bg dark:bg-dark-card-bg rounded-xl border border-border-color dark:border-dark-border-color p-6 shadow-sm">
                        <h3 className="text-lg font-semibold text-text-color dark:text-dark-text-color mb-4 flex items-center gap-2">
                            <Icon name="key" className="text-primary" />
                            Conexão (OpenRouter)
                        </h3>
                        <div>
                            <label className="block text-sm font-medium text-text-secondary dark:text-dark-text-secondary mb-1">
                                OpenRouter API Key
                            </label>
                            <input
                                type="password"
                                value={formData.apiKey}
                                onChange={(e) => setFormData({ ...formData, apiKey: e.target.value })}
                                className="w-full bg-secondary dark:bg-dark-secondary border border-border-color dark:border-dark-border-color rounded-lg px-4 py-3 text-sm focus:ring-2 focus:ring-primary outline-none transition-all"
                                placeholder="sk-or-..."
                            />
                        </div>
                    </div>

                    {/* ACTIONS */}
                    <div className="flex justify-end pt-4">
                        <button
                            onClick={handleSave}
                            disabled={saving}
                            className={`flex items-center gap-2 px-6 py-3 bg-primary hover:bg-primary-dark text-white font-medium rounded-xl shadow-lg shadow-primary/30 transition-all transform hover:-translate-y-0.5 ${saving ? 'opacity-75 cursor-not-allowed' : ''}`}
                        >
                            {saving ? (
                                <>
                                    <Icon name="sync" className="animate-spin" /> Salvando...
                                </>
                            ) : (
                                <>
                                    <Icon name="save" /> Salvar Configurações do Bot
                                </>
                            )}
                        </button>
                    </div>
                </div>
            ) : (
                <div className="text-center py-20 opacity-50">
                    <Icon name="touch_app" className="text-6xl mb-4" />
                    <p className="text-xl">Selecione uma conexão acima para começar.</p>
                </div>
            )}
        </div>
    );
};
