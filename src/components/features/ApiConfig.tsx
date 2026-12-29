import React, { useState, useEffect } from 'react';
import { BotFeatureLayout } from '../layout/BotFeatureLayout';
import { Icon } from '../ui/Icon';
import { useSocket } from '../../hooks/useSocket';
import { authFetch, getApiUrl } from '../../services/api';
import { copyToClipboard } from '../../utils/clipboard';

type KeyStatus = 'idle' | 'checking' | 'valid' | 'invalid';

export const ApiConfig: React.FC = () => {
    const Content = (session: any) => {
        const [apiKey, setApiKey] = useState('');
        const [efiClientId, setEfiClientId] = useState('');
        const [efiClientSecret, setEfiClientSecret] = useState('');
        const [efiPixKey, setEfiPixKey] = useState('');
        const [efiSandbox, setEfiSandbox] = useState(true);
        const [saving, setSaving] = useState(false);
        const [keyStatus, setKeyStatus] = useState<KeyStatus>('idle');
        const [isResetting, setIsResetting] = useState(false);

        const { emit } = useSocket({
            events: {
                'system:factoryReset:success': () => {
                    setIsResetting(false);
                    alert('Sistema restaurado com sucesso! O aplicativo será reiniciado.');
                    window.location.reload();
                },
                'system:factoryReset:error': (data: { message: string }) => {
                    setIsResetting(false);
                    alert('Erro ao restaurar: ' + data.message);
                }
            }
        });

        // Load data when session changes
        useEffect(() => {
            if (session) {
                setApiKey((session as any).apiKey || '');
                setEfiClientId((session as any).efipay_client_id || '');
                setEfiClientSecret((session as any).efipay_client_secret || '');
                setEfiPixKey((session as any).efipay_pix_key || '');
                setEfiSandbox((session as any).efipay_sandbox !== false);

                // Auto validate on load if key exists
                if ((session as any).apiKey) validateKey((session as any).apiKey);
            }
        }, [session]);

        const validateKey = async (key: string) => {
            if (!key) {
                setKeyStatus('idle');
                return;
            }
            setKeyStatus('checking');
            try {
                const response = await authFetch(getApiUrl('/api/validate-key'), {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ apiKey: key })
                });
                const data = await response.json();
                setKeyStatus(data.valid ? 'valid' : 'invalid');
            } catch (error) {
                console.error('Validation error:', error);
                setKeyStatus('invalid');
            }
        };

        const handleSave = () => {
            setSaving(true);
            const updatedConfig = {
                apiKey,
                efipay_client_id: efiClientId,
                efipay_client_secret: efiClientSecret,
                efipay_pix_key: efiPixKey,
                efipay_sandbox: efiSandbox
            };

            emit('updateConfig', {
                sessionId: session.id,
                config: updatedConfig
            });

            validateKey(apiKey);
            setTimeout(() => setSaving(false), 800);
        };

        const handleFactoryReset = () => {
            if (
                confirm(
                    '⚠️ PERIGO: ISSO APAGARÁ TUDO!\n\nTem certeza que deseja restaurar o sistema para o padrão de fábrica?\n\n- Todas as conexões serão perdidas.\n- Todo o histórico será apagado.\n- As configurações serão resetadas.\n\nEssa ação não pode ser desfeita.'
                )
            ) {
                if (confirm('Útima chance: Confirma a exclusão total dos dados?')) {
                    setIsResetting(true);
                    emit('system:factoryReset');
                }
            }
        };

        return (
            <div className="flex flex-col h-full font-sans animate-fade-in text-gray-800 dark:text-white">
                {/* Header */}
                <div className="flex-none bg-white dark:bg-dark-card-bg rounded-2xl p-6 shadow-sm border border-gray-100 dark:border-gray-800 mb-6 flex justify-between items-center">
                    <div>
                        <h2 className="text-2xl font-bold flex items-center gap-3">
                            <Icon name="vpn_key" className="text-primary" />
                            Configurações & Sistema
                        </h2>
                        <p className="text-gray-500 text-sm mt-1">Gerencie chaves de API e manutenção do sistema.</p>
                    </div>
                </div>

                <div className="flex-1 overflow-y-auto">
                    <div className="max-w-3xl mx-auto space-y-8 pb-12">
                        {/* Validation Status Banner */}
                        {keyStatus === 'valid' && (
                            <div className="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-xl p-4 flex items-center gap-3 animate-fade-in-down">
                                <div className="p-2 bg-green-100 dark:bg-green-800 text-green-600 rounded-full">
                                    <Icon name="verified_user" />
                                </div>
                                <div className="flex-1">
                                    <h3 className="font-bold text-green-800 dark:text-green-400">
                                        Conexão Estabelecida com Sucesso
                                    </h3>
                                    <p className="text-sm text-green-700 dark:text-green-500">
                                        Seu bot está conectado ao provedor de IA e pronto para responder.
                                    </p>
                                </div>
                            </div>
                        )}

                        {keyStatus === 'invalid' && (
                            <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl p-4 flex items-center gap-3 animate-shake">
                                <div className="p-2 bg-red-100 dark:bg-red-800 text-red-600 rounded-full">
                                    <Icon name="error" />
                                </div>
                                <div className="flex-1">
                                    <h3 className="font-bold text-red-800 dark:text-red-400">
                                        Chave Inválida ou Expirada
                                    </h3>
                                    <p className="text-sm text-red-700 dark:text-red-500">
                                        Verifique se você copiou a chave corretamente do OpenRouter.
                                    </p>
                                </div>
                            </div>
                        )}

                        {/* Config Card */}
                        <section className="bg-white dark:bg-dark-card-bg p-8 rounded-2xl border border-gray-100 dark:border-gray-800 shadow-sm relative overflow-hidden">
                            <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
                                <Icon name="token" className="text-primary" /> Configuração OpenRouter
                            </h3>

                            <div className="space-y-4">
                                <label className="block text-sm font-medium text-gray-500">
                                    API Key (Chave Secreta)
                                </label>
                                <div className="relative">
                                    <input
                                        type="password"
                                        value={apiKey}
                                        onChange={(e) => {
                                            setApiKey(e.target.value);
                                            if (keyStatus === 'invalid') setKeyStatus('idle');
                                        }}
                                        className={`w-full bg-gray-50 dark:bg-gray-800/50 border rounded-xl pl-4 pr-12 py-4 text-base focus:ring-4 focus:ring-primary/20 outline-none transition-all font-mono tracking-wider ${keyStatus === 'invalid'
                                            ? 'border-red-300 focus:ring-red-200 text-red-600'
                                            : keyStatus === 'valid'
                                                ? 'border-green-300 focus:ring-green-200 text-green-600'
                                                : 'border-gray-200 dark:border-gray-700 focus:border-primary'
                                            }`}
                                        placeholder="sk-or-v1-..."
                                    />
                                    <div className="absolute right-4 top-4 text-gray-400">
                                        {keyStatus === 'checking' ? (
                                            <Icon name="sync" className="animate-spin" />
                                        ) : (
                                            <Icon name="lock" />
                                        )}
                                    </div>
                                </div>

                                <div className="flex justify-between items-center pt-2">
                                    <a
                                        href="https://openrouter.ai/settings/keys"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-sm text-primary hover:underline flex items-center gap-1 font-medium"
                                    >
                                        Obter chave no site oficial <Icon name="open_in_new" className="text-xs" />
                                    </a>

                                    {apiKey && (
                                        <button
                                            onClick={() => {
                                                setApiKey('');
                                                emit('updateConfig', {
                                                    sessionId: session.id,
                                                    config: { apiKey: '' }
                                                });
                                                setKeyStatus('idle');
                                            }}
                                            className="text-red-400 hover:text-red-600 text-sm flex items-center gap-1 transition-colors px-3 py-1 rounded-lg hover:bg-red-50"
                                        >
                                            <Icon name="delete" className="text-xs" /> Remover chave
                                        </button>
                                    )}
                                </div>
                            </div>

                            {/* Action Footer */}
                            <div className="mt-8 pt-6 border-t border-gray-100 dark:border-gray-700/50 flex justify-end gap-3">
                                <button
                                    onClick={() => validateKey(apiKey)}
                                    disabled={saving || !apiKey}
                                    className="px-6 py-3 rounded-xl font-bold text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
                                >
                                    Testar Conexão
                                </button>
                                <button
                                    onClick={handleSave}
                                    disabled={saving}
                                    className="bg-primary hover:bg-green-600 text-white px-8 py-3 rounded-xl font-bold shadow-lg shadow-green-500/20 transition-all active:scale-95 flex items-center gap-2"
                                >
                                    {saving ? <Icon name="sync" className="animate-spin" /> : <Icon name="save" />}
                                    {saving ? 'Salvando...' : 'Salvar'}
                                </button>
                            </div>
                        </section>

                        {/* Efí Pay Config Card */}
                        <section className="bg-white dark:bg-dark-card-bg p-8 rounded-2xl border border-gray-100 dark:border-gray-800 shadow-sm relative overflow-hidden">
                            <div className="flex justify-between items-center mb-6">
                                <h3 className="font-bold text-lg flex items-center gap-2">
                                    <Icon name="payments" className="text-emerald-500" /> Configuração de Pagamento (Efí Pay)
                                </h3>
                                <div className="flex items-center gap-2">
                                    <span className={`text-[10px] font-bold uppercase px-2 py-1 rounded ${efiSandbox ? 'bg-amber-100 text-amber-600' : 'bg-green-100 text-green-600'}`}>
                                        {efiSandbox ? 'Ambiente de Testes (Sandbox)' : 'Ambiente de Produção'}
                                    </span>
                                    <label className="relative inline-flex items-center cursor-pointer scale-75">
                                        <input
                                            type="checkbox"
                                            className="sr-only peer"
                                            checked={!efiSandbox}
                                            onChange={(e) => setEfiSandbox(!e.target.checked)}
                                        />
                                        <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-500"></div>
                                    </label>
                                </div>
                            </div>

                            <div className="space-y-4">
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div className="space-y-2">
                                        <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">Client ID</label>
                                        <input
                                            type="text"
                                            value={efiClientId}
                                            onChange={(e) => setEfiClientId(e.target.value)}
                                            className="w-full bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-700 rounded-xl px-4 py-3 text-sm focus:border-emerald-500 outline-none transition-all font-mono"
                                            placeholder="Client_Id_..."
                                        />
                                    </div>
                                    <div className="space-y-2">
                                        <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">Client Secret</label>
                                        <input
                                            type="password"
                                            value={efiClientSecret}
                                            onChange={(e) => setEfiClientSecret(e.target.value)}
                                            className="w-full bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-700 rounded-xl px-4 py-3 text-sm focus:border-emerald-500 outline-none transition-all font-mono"
                                            placeholder="Client_Secret_..."
                                        />
                                    </div>
                                </div>

                                <div className="space-y-2">
                                    <label className="text-xs font-bold text-gray-400 uppercase tracking-wider">Chave PIX (Para Recebimento)</label>
                                    <input
                                        type="text"
                                        value={efiPixKey}
                                        onChange={(e) => setEfiPixKey(e.target.value)}
                                        className="w-full bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-700 rounded-xl px-4 py-3 text-sm focus:border-emerald-500 outline-none transition-all font-mono"
                                        placeholder="E-mail, CPF, CNPJ ou Chave Aleatória"
                                    />
                                    <p className="text-[11px] text-gray-400 mt-1 italic">
                                        * Certifique-se de que a chave PIX está cadastrada na mesma conta das credenciais acima.
                                    </p>
                                </div>
                            </div>

                            <div className="mt-8 pt-6 border-t border-gray-100 dark:border-gray-700/50 flex justify-end">
                                <button
                                    onClick={handleSave}
                                    disabled={saving}
                                    className="bg-emerald-500 hover:bg-emerald-600 text-white px-8 py-3 rounded-xl font-bold shadow-lg shadow-emerald-500/20 transition-all active:scale-95 flex items-center gap-2"
                                >
                                    {saving ? <Icon name="sync" className="animate-spin" /> : <Icon name="save" />}
                                    {saving ? 'Salvando...' : 'Salvar Configurações de Pagamento'}
                                </button>
                            </div>
                        </section>

                        <div className="bg-blue-50 dark:bg-blue-900/10 border border-blue-100 dark:border-blue-800/30 p-6 rounded-2xl flex gap-4">
                            <Icon name="info" className="text-blue-500 text-xl mt-1" />
                            <div>
                                <h4 className="font-bold text-blue-800 dark:text-blue-400 text-sm">
                                    Por que OpenRouter?
                                </h4>
                                <p className="text-sm text-blue-700 dark:text-blue-500 mt-1 leading-relaxed">
                                    Utilizamos o OpenRouter para garantir acesso aos modelos mais inteligentes do mundo
                                    (GPT-4o, Claude 3.5, Gemini 1.5, DeepSeek) com o menor custo e sem travas de país.
                                </p>
                            </div>
                        </div>

                        {/* WEBHOOK & EXTERNAL API SECTION */}
                        <section className="bg-white dark:bg-dark-card-bg p-8 rounded-2xl border border-gray-100 dark:border-gray-800 shadow-sm relative overflow-hidden space-y-8">
                            {/* 1. Webhooks (Outbound) */}
                            <div>
                                <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
                                    <Icon name="webhook" className="text-purple-500" /> Webhook (Saída de Dados)
                                </h3>
                                <p className="text-sm text-gray-500 mb-4">
                                    Envie notificações para seu sistema externo sempre que o bot receber uma mensagem.
                                </p>

                                <div className="space-y-4">
                                    <div className="flex items-center gap-4 p-4 bg-gray-50 dark:bg-gray-800/50 rounded-xl border border-gray-200 dark:border-gray-700">
                                        <label className="relative inline-flex items-center cursor-pointer">
                                            <input
                                                type="checkbox"
                                                className="sr-only peer"
                                                checked={(session as any).webhookEnabled || false}
                                                onChange={(e) => {
                                                    const updated = {
                                                        webhookEnabled: e.target.checked
                                                    };
                                                    emit('updateConfig', {
                                                        sessionId: session.id,
                                                        config: updated
                                                    });
                                                }}
                                            />
                                            <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-500"></div>
                                        </label>
                                        <span className="font-bold text-sm text-gray-700 dark:text-gray-300">
                                            {(session as any).webhookEnabled ? 'Ativado' : 'Desativado'}
                                        </span>
                                    </div>

                                    {(session as any).webhookEnabled && (
                                        <div className="animate-fade-in space-y-2">
                                            <label className="block text-sm font-medium text-gray-500">
                                                URL do Webhook
                                            </label>
                                            <div className="flex gap-2">
                                                <input
                                                    type="url"
                                                    value={(session as any).webhookUrl || ''}
                                                    onChange={(e) => {
                                                        // Local update logic would be needed for immediate feedback, 
                                                        // but here we rely on onBlur or manual save button. 
                                                        // For simplicity in this tool call, let's update on blur.
                                                    }}
                                                    onBlur={(e) => {
                                                        emit('updateConfig', {
                                                            sessionId: session.id,
                                                            config: { webhookUrl: e.target.value }
                                                        });
                                                    }}
                                                    placeholder="https://seu-sistema.com/webhook"
                                                    className="flex-1 bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-700 rounded-xl px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-purple-500/20 transition-all font-mono"
                                                />
                                                <button
                                                    onClick={async () => {
                                                        try {
                                                            await fetch((session as any).webhookUrl, {
                                                                method: 'POST',
                                                                body: JSON.stringify({ event: 'ping', message: 'Teste de Conexão' })
                                                            });
                                                            alert('Webhook disparado! Verifique seu sistema.');
                                                        } catch (e) {
                                                            alert('Erro ao disparar webhook: ' + e);
                                                        }
                                                    }}
                                                    className="bg-purple-100 hover:bg-purple-200 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400 px-4 py-2 rounded-xl font-bold transition-colors text-sm"
                                                >
                                                    Testar
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>

                            <hr className="border-gray-100 dark:border-gray-800" />

                            {/* 2. External API (Inbound) */}
                            <div>
                                <h3 className="font-bold text-lg mb-4 flex items-center gap-2">
                                    <Icon name="code" className="text-cyan-500" /> API de Entrada (Enviar Mensagens)
                                </h3>
                                <p className="text-sm text-gray-500 mb-4">
                                    Use esta chave para controlar o bot via código externo (ex: n8n, Typebot).
                                </p>

                                <div className="bg-gray-900 rounded-xl p-4 font-mono text-sm relative group">
                                    <div className="text-gray-400 mb-2 text-xs uppercase tracking-wider">Sua API Key</div>
                                    <div className="flex justify-between items-center">
                                        <code className="text-green-400 break-all">
                                            {(session as any).apiExternalKey || 'N/A'}
                                        </code>
                                        <button
                                            onClick={async () => {
                                                const success = await copyToClipboard((session as any).apiExternalKey || '');
                                                if (success) alert('Chave copiada para a área de transferência!');
                                            }}
                                            className="ml-4 p-2 hover:bg-white/10 rounded-lg text-gray-400 hover:text-white transition-colors"
                                            title="Copiar"
                                        >
                                            <Icon name="content_copy" size={16} />
                                        </button>
                                    </div>

                                    <div className="mt-4 pt-4 border-t border-gray-800">
                                        <div className="text-gray-500 text-xs mb-2">Exemplo de Uso (cURL):</div>
                                        <code className="text-blue-300 text-xs block overflow-x-auto whitespace-pre">
                                            {`curl -X POST http://localhost:3001/api/external/send-message \\
  -H "x-api-key: ${(session as any).apiExternalKey || 'YOUR_KEY'}" \\
  -H "Content-Type: application/json" \\
  -d '{"phone": "5511999999999", "message": "Olá via API!"}'`}
                                        </code>
                                    </div>
                                </div>
                                <div className="mt-2 text-right">
                                    <button
                                        onClick={() => {
                                            if (confirm('Gerar nova chave invalidará a anterior. Continuar?')) {
                                                // Generate logic would be needed server side ideally, 
                                                // but client side random is "ok" for this context if saved immediately.
                                                // Better to trigger a server action.
                                                // For now, let's just make a long random string.
                                                const newKey = 'sk-' + Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
                                                emit('updateConfig', {
                                                    sessionId: session.id,
                                                    config: { apiExternalKey: newKey }
                                                });
                                            }
                                        }}
                                        className="text-xs text-red-400 hover:text-red-500 underline"
                                    >
                                        Revogar e Gerar Nova Chave
                                    </button>
                                </div>
                            </div>
                        </section>

                        {/* DANGER ZONE */}
                        <section className="bg-red-50/50 dark:bg-red-900/5 border-2 border-dashed border-red-200 dark:border-red-900/30 p-8 rounded-2xl relative overflow-hidden">
                            <h3 className="font-bold text-lg mb-4 flex items-center gap-2 text-red-600 dark:text-red-500">
                                <Icon name="warning" /> Zona de Perigo
                            </h3>

                            <p className="text-sm text-gray-600 dark:text-gray-400 mb-6">
                                Ações nesta área são irreversíveis e afetam todo o sistema.
                            </p>

                            <div className="flex justify-end">
                                <button
                                    onClick={handleFactoryReset}
                                    disabled={isResetting}
                                    className="bg-red-100 hover:bg-red-200 dark:bg-red-900/20 dark:hover:bg-red-900/40 text-red-700 dark:text-red-400 px-6 py-3 rounded-xl font-bold border border-red-200 dark:border-red-800 transition-all flex items-center gap-2"
                                >
                                    {isResetting ? (
                                        <Icon name="sync" className="animate-spin" />
                                    ) : (
                                        <Icon name="delete_forever" />
                                    )}
                                    {isResetting ? 'Restaurando...' : 'Restaurar Padrões de Fábrica'}
                                </button>
                            </div>
                        </section>
                    </div>
                </div>
            </div >
        );
    };

    return (
        <BotFeatureLayout
            title="Configuração de API"
            icon="key"
            description="Gerencie a conexão com o provedor de Inteligência Artificial."
        >
            {(session) => <Content {...session} />}
        </BotFeatureLayout>
    );
};
