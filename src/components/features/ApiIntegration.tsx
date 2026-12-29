import React, { useState, useEffect } from 'react';
import { BotFeatureLayout } from '../layout/BotFeatureLayout';
import { Icon } from '../ui/Icon';
import { useSocket } from '../../hooks/useSocket';
import { copyToClipboard } from '../../utils/clipboard';

export const ApiIntegration: React.FC = () => {
    const Content = (session: any) => {
        const [webhookUrl, setWebhookUrl] = useState('');
        const [webhookEnabled, setWebhookEnabled] = useState(false);
        const [apiExternalKey, setApiExternalKey] = useState('');
        const [saving, setSaving] = useState(false);

        const { emit } = useSocket({});

        useEffect(() => {
            if (session) {
                setWebhookUrl(session.webhookUrl || '');
                setWebhookEnabled(!!session.webhookEnabled);
                setApiExternalKey(session.apiExternalKey || '');
            }
            // Só ao trocar de bot: a lista recarrega a cada 10 s e apagaria o que está sendo digitado.
        }, [session.id]);

        const handleSaveWebhook = () => {
            setSaving(true);
            emit('updateConfig', {
                sessionId: session.id,
                config: { 
                    webhookUrl,
                    webhookEnabled
                }
            });
            setTimeout(() => setSaving(false), 800);
        };

        const handleGenerateKey = () => {
            if (confirm('Gerar uma nova chave invalidará a anterior imediatamente. Deseja continuar?')) {
                const newKey = 'sk-' + Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
                setApiExternalKey(newKey);
                emit('updateConfig', {
                    sessionId: session.id,
                    config: { apiExternalKey: newKey }
                });
            }
        };

        const testWebhook = async () => {
            if (!webhookUrl) return alert('Insira uma URL primeiro.');
            try {
                const response = await fetch(webhookUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'X-API-KEY': apiExternalKey },
                    body: JSON.stringify({ event: 'test', message: 'Ping do MultBot AI', timestamp: Date.now() })
                });
                alert('Teste enviado! Status: ' + response.status);
            } catch (e: any) {
                alert('Erro ao testar webhook: ' + e.message);
            }
        };

        return (
            <div className="flex flex-col h-full font-sans animate-fade-in text-gray-800 dark:text-white">
                <div className="flex-none bg-white dark:bg-dark-card-bg rounded-2xl p-6 shadow-sm border border-gray-100 dark:border-gray-800 mb-6">
                    <h2 className="text-2xl font-bold flex items-center gap-3">
                        <Icon name="api" className="text-primary" />
                        Gateway de API & Webhooks
                    </h2>
                    <p className="text-gray-500 text-sm mt-1">Conecte o MultBot ao Lovable, Bubble, Zapier ou seu próprio sistema.</p>
                </div>

                <div className="flex-1 overflow-y-auto space-y-6 pb-12">
                    {/* API KEY SECTION */}
                    <section className="bg-white dark:bg-dark-card-bg p-8 rounded-2xl border border-gray-100 dark:border-gray-800 shadow-sm">
                        <div className="flex justify-between items-start mb-6">
                            <div>
                                <h3 className="font-bold text-lg flex items-center gap-2 text-primary">
                                    <Icon name="key" /> Autenticação por Chave
                                </h3>
                                <p className="text-sm text-gray-500">Sua API Key secreta para autenticar requisições externas.</p>
                            </div>
                            <button
                                onClick={handleGenerateKey}
                                className="text-xs text-red-500 hover:text-red-700 font-bold border border-red-200 dark:border-red-900/30 px-3 py-1.5 rounded-lg transition-colors"
                            >
                                REGENERAR CHAVE
                            </button>
                        </div>

                        <div className="bg-gray-900 rounded-xl p-5 font-mono group relative border border-white/5">
                            <div className="text-gray-500 mb-2 text-xs uppercase tracking-widest">Secret API Key</div>
                            <div className="flex justify-between items-center bg-black/30 p-3 rounded-lg border border-white/5">
                                <code className="text-green-400 break-all select-all font-bold">
                                    {apiExternalKey || 'GERANDO...'}
                                </code>
                                <button
                                    onClick={() => {
                                        copyToClipboard(apiExternalKey);
                                        alert('Copiado!');
                                    }}
                                    className="p-2 hover:bg-white/10 rounded-lg text-gray-400 transition-all hover:scale-110"
                                >
                                    <Icon name="content_copy" size={18} />
                                </button>
                            </div>
                        </div>

                        <div className="mt-6 flex gap-4 p-4 bg-primary/5 rounded-xl border border-primary/10">
                            <Icon name="info" className="text-primary mt-0.5" />
                            <div className="text-sm text-gray-600 dark:text-gray-400">
                                <b>Importante:</b> Nunca compartilhe sua API Key em locais públicos. Ela dá controle total sobre os envios de mensagens desta conexão.
                            </div>
                        </div>
                    </section>

                    {/* WEBHOOK SECTION */}
                    <section className="bg-white dark:bg-dark-card-bg p-8 rounded-2xl border border-gray-100 dark:border-gray-800 shadow-sm">
                        <div className="flex justify-between items-center mb-6">
                            <div>
                                <h3 className="font-bold text-lg flex items-center gap-2 text-purple-500">
                                    <Icon name="webhook" /> Webhook (Notificações em Tempo Real)
                                </h3>
                                <p className="text-sm text-gray-500">Receba avisos no seu sistema externo quando novas mensagens chegarem.</p>
                            </div>
                            <label className="relative inline-flex items-center cursor-pointer">
                                <input
                                    type="checkbox"
                                    className="sr-only peer"
                                    checked={webhookEnabled}
                                    onChange={(e) => setWebhookEnabled(e.target.checked)}
                                />
                                <div className="w-12 h-6 bg-gray-200 peer-focus:outline-none rounded-full peer dark:bg-gray-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-500"></div>
                            </label>
                        </div>

                        <div className="space-y-4">
                            <label className="block text-xs font-bold text-gray-400 uppercase tracking-widest">URL de Destino (Endpoint)</label>
                            <div className="flex gap-3">
                                <div className="relative flex-1">
                                    <div className="absolute left-3 top-3.5 text-gray-400">
                                        <Icon name="link" size={18} />
                                    </div>
                                    <input
                                        type="url"
                                        value={webhookUrl}
                                        onChange={(e) => setWebhookUrl(e.target.value)}
                                        placeholder="https://seu-lovable-app.com/api/webhook"
                                        className="w-full bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-700 rounded-xl pl-10 pr-4 py-3.5 text-sm outline-none focus:ring-2 focus:ring-purple-500/20 transition-all font-mono"
                                    />
                                </div>
                                <button
                                    onClick={testWebhook}
                                    className="bg-purple-100 hover:bg-purple-200 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400 px-6 py-3 rounded-xl font-bold transition-all text-sm flex items-center gap-2"
                                >
                                    <Icon name="play_arrow" /> TESTAR
                                </button>
                            </div>

                            <div className="flex justify-end pt-4">
                                <button
                                    onClick={handleSaveWebhook}
                                    disabled={saving}
                                    className="bg-purple-500 hover:bg-purple-600 text-white px-10 py-3 rounded-xl font-bold shadow-lg shadow-purple-500/20 transition-all active:scale-95 flex items-center gap-2"
                                >
                                    {saving ? <Icon name="sync" className="animate-spin" /> : <Icon name="save" />}
                                    {saving ? 'SALVANDO...' : 'SALVAR WEBHOOK'}
                                </button>
                            </div>
                        </div>
                    </section>

                    {/* DOCUMENTATION PANEL */}
                    <section className="bg-gray-900 p-8 rounded-2xl border border-white/10 shadow-xl overflow-hidden text-white">
                        <h3 className="font-bold text-lg mb-6 flex items-center gap-2 text-cyan-400">
                            <Icon name="description" /> Documentação da API
                        </h3>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                            <div className="space-y-4">
                                <h4 className="text-sm font-bold uppercase tracking-widest text-gray-500">Enviar Mensagem (POST)</h4>
                                <div className="bg-black/50 p-4 rounded-xl border border-white/5 space-y-2">
                                    <code className="text-cyan-400 text-xs block bg-black/30 p-2 rounded">/api/external/send-message</code>
                                    <pre className="text-[10px] text-blue-300 bg-black/30 p-2 rounded overflow-x-auto">
{`{
  "phone": "5511...",
  "message": "Olá!",
  "type": "text" 
}`}
                                    </pre>
                                </div>

                                <h4 className="text-sm font-bold uppercase tracking-widest text-gray-500">Contatos & Grupos (GET)</h4>
                                <div className="bg-black/50 p-4 rounded-xl border border-white/5 space-y-2">
                                    <code className="text-cyan-400 text-xs block bg-black/30 p-2 rounded">/api/external/contacts</code>
                                    <code className="text-cyan-400 text-xs block bg-black/30 p-2 rounded">/api/external/groups</code>
                                </div>
                            </div>

                            <div className="space-y-4">
                                <h4 className="text-sm font-bold uppercase tracking-widest text-gray-500">Exemplo Javascript (Fetch)</h4>
                                <pre className="text-[10px] text-green-300 bg-black/50 p-4 rounded-xl border border-white/5 overflow-x-auto">
{`// Exemplo: Enviar presença "Digitando"
fetch('http://127.0.0.1:3701/api/external/send-presence', {
  method: 'POST',
  headers: {
    'x-api-key': '${apiExternalKey || 'YOUR_KEY'}',
    'Content-Type': 'application/json'
  },
  body: JSON.stringify({
    phone: '5511999999999',
    presence: 'composing'
  })
});`}
                                </pre>
                                <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-lg">
                                    <p className="text-[10px] text-amber-400">
                                        <b>Endpoints Adicionais:</b> <br/>
                                        • <code className="text-white">/api/external/me</code> - Ver dados da conta conectada.<br/>
                                        • <code className="text-white">/api/external/session/restart</code> - Reiniciar conexão remotamente.
                                    </p>
                                </div>
                            </div>
                        </div>

                        <div className="mt-8 p-4 bg-cyan-500/10 rounded-xl border border-cyan-500/20 flex gap-4">
                            <Icon name="tips_and_updates" className="text-cyan-400" />
                            <div className="text-xs text-gray-400 leading-relaxed">
                                <b>Dica de Integração:</b> O campo <code className="text-cyan-400">type</code> aceita: <code className="text-white">text</code>, <code className="text-white">image</code>, <code className="text-white">audio</code> e <code className="text-white">video</code>. Para arquivos, envie a URL no campo <code className="text-cyan-400">mediaUrl</code>.
                            </div>
                        </div>
                    </section>
                </div>
            </div>
        );
    };

    return (
        <BotFeatureLayout
            title="Desenvolvedores & API"
            icon="developer_mode"
            description="Integre o MultBot com sistemas externos usando webhooks e endpoints REST."
        >
            {(session) => <Content {...session} />}
        </BotFeatureLayout>
    );
};
