import React, { useState, useEffect, useRef } from 'react';
import { authFetch, getApiUrl } from '../../services/api';
import { Icon } from '../ui/Icon';

interface Message {
    role: 'user' | 'assistant';
    content: string;
    timestamp: number;
}

interface Session {
    id: string;
    name: string;
    active: boolean;
}

export const TestLab: React.FC = () => {
    const [sessions, setSessions] = useState<Session[]>([]);
    const [selectedSessionId, setSelectedSessionId] = useState<string>('');
    const [messages, setMessages] = useState<Message[]>([]);
    const [input, setInput] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const messagesEndRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        loadSessions();
    }, []);

    useEffect(() => {
        scrollToBottom();
    }, [messages]);

    const loadSessions = async () => {
        try {
            const response = await authFetch(getApiUrl('/api/sessions'));
            const data = await response.json();
            setSessions(data);
            if (data.length > 0) {
                setSelectedSessionId(data[0].id);
            }
        } catch (error) {
            console.error('Erro ao carregar sessões:', error);
        }
    };

    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    };

    const handleSendMessage = async (e?: React.FormEvent) => {
        e?.preventDefault();
        if (!input.trim() || !selectedSessionId || isLoading) return;

        const userMsg: Message = { role: 'user', content: input, timestamp: Date.now() };
        setMessages((prev) => [...prev, userMsg]);
        setInput('');
        setIsLoading(true);

        try {
            const history = messages.map((m) => ({ role: m.role, content: m.content }));

            const response = await authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/test-chat`), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: userMsg.content, history })
            });

            const data = await response.json();

            if (data.error) throw new Error(data.error);

            const botMsg: Message = {
                role: 'assistant',
                content: data.response || 'Sem resposta...',
                timestamp: Date.now()
            };
            setMessages((prev) => [...prev, botMsg]);
        } catch (error: any) {
            console.error('Erro no chat:', error);
            const errorMsg: Message = {
                role: 'assistant',
                content: `Erro: ${error.message || 'Falha ao comunicar com o bot'}`,
                timestamp: Date.now()
            };
            setMessages((prev) => [...prev, errorMsg]);
        } finally {
            setIsLoading(false);
        }
    };

    const clearChat = () => {
        setMessages([]);
    };

    return (
        <div className="h-full flex flex-col gap-6 max-w-5xl mx-auto animate-fade-in">
            {/* Header / Session Select */}
            <div className="flex items-center justify-between p-6 bg-white dark:bg-[#1E293B] rounded-2xl shadow-sm border border-border-color dark:border-[#334155]">
                <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-purple-500/10 flex items-center justify-center">
                        <Icon name="science" className="text-purple-500 text-2xl" />
                    </div>
                    <div>
                        <h2 className="text-2xl font-bold text-text-color dark:text-white">Laboratório de IA</h2>
                        <p className="text-text-secondary dark:text-gray-400">
                            Teste as respostas e a personalidade do seu bot em tempo real.
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-4">
                    <select
                        value={selectedSessionId}
                        onChange={(e) => setSelectedSessionId(e.target.value)}
                        className="px-4 py-2 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-[#0F172A] text-text-color dark:text-white focus:ring-2 focus:ring-purple-500 outline-none transition-all"
                    >
                        {sessions.map((s) => (
                            <option key={s.id} value={s.id}>
                                {s.name || s.id}
                            </option>
                        ))}
                    </select>
                    <button
                        onClick={clearChat}
                        className="p-2 text-gray-400 hover:text-red-500 transition-colors"
                        title="Limpar Conversa"
                    >
                        <Icon name="delete" />
                    </button>
                </div>
            </div>

            {/* Chat Area */}
            <div className="flex-1 bg-white dark:bg-[#0F172A] rounded-2xl shadow-lg border border-border-color dark:border-[#1E293B] overflow-hidden flex flex-col relative">
                {/* Wallpaper effect */}
                <div
                    className="absolute inset-0 opacity-[0.03] pointer-events-none"
                    style={{
                        backgroundImage: 'radial-gradient(circle at 20px 20px, gray 2px, transparent 0)',
                        backgroundSize: '40px 40px'
                    }}
                ></div>

                {/* Messages List */}
                <div className="flex-1 overflow-y-auto p-6 space-y-6 custom-scrollbar relative z-10">
                    {messages.length === 0 && (
                        <div className="h-full flex flex-col items-center justify-center text-center opacity-40">
                            <Icon name="science" className="text-6xl mb-4 text-purple-500" />
                            <h3 className="text-xl font-bold text-text-color dark:text-white">Ambiente de Teste</h3>
                            <p className="max-w-md text-text-secondary dark:text-gray-400 mt-2">
                                Envie uma mensagem para validar se o bot está respondendo conforme a personalidade
                                configurada.
                            </p>
                        </div>
                    )}

                    {messages.map((msg, idx) => (
                        <div
                            key={idx}
                            className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'} animate-slide-up`}
                        >
                            <div
                                className={`
                                max-w-[80%] rounded-2xl p-4 shadow-sm relative
                                ${
                                    msg.role === 'user'
                                        ? 'bg-purple-600 text-white rounded-br-none'
                                        : 'bg-gray-100 dark:bg-[#1E293B] text-text-color dark:text-white rounded-bl-none border border-gray-200 dark:border-gray-700'
                                }
                            `}
                            >
                                <div className="text-sm md:text-base whitespace-pre-wrap leading-relaxed">
                                    {msg.content}
                                </div>
                                <span
                                    className={`text-[10px] absolute bottom-1 ${msg.role === 'user' ? 'right-3 text-purple-200' : 'left-3 text-gray-400'}`}
                                >
                                    {new Date(msg.timestamp).toLocaleTimeString([], {
                                        hour: '2-digit',
                                        minute: '2-digit'
                                    })}
                                </span>
                            </div>
                        </div>
                    ))}

                    {isLoading && (
                        <div className="flex justify-start animate-fade-in">
                            <div className="bg-gray-100 dark:bg-[#1E293B] rounded-2xl rounded-bl-none p-4 border border-gray-200 dark:border-gray-700 flex gap-1 items-center">
                                <div
                                    className="w-2 h-2 bg-purple-500 rounded-full animate-bounce"
                                    style={{ animationDelay: '0ms' }}
                                />
                                <div
                                    className="w-2 h-2 bg-purple-500 rounded-full animate-bounce"
                                    style={{ animationDelay: '150ms' }}
                                />
                                <div
                                    className="w-2 h-2 bg-purple-500 rounded-full animate-bounce"
                                    style={{ animationDelay: '300ms' }}
                                />
                            </div>
                        </div>
                    )}
                    <div ref={messagesEndRef} />
                </div>

                {/* Input Area */}
                <form
                    onSubmit={handleSendMessage}
                    className="p-4 bg-white dark:bg-[#1E293B] border-t border-border-color dark:border-[#334155] flex gap-4 relative z-20"
                >
                    <input
                        type="text"
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        placeholder="Digite uma mensagem para testar..."
                        className="flex-1 bg-gray-50 dark:bg-[#0F172A] text-text-color dark:text-white border-none rounded-xl px-4 py-3 focus:ring-2 focus:ring-purple-500/50 outline-none transition-all placeholder:text-gray-400"
                    />
                    <button
                        type="submit"
                        disabled={!input.trim() || isLoading || !selectedSessionId}
                        className="bg-purple-600 hover:bg-purple-700 text-white p-3 rounded-xl disabled:opacity-50 disabled:cursor-not-allowed transition-all hover:scale-105 active:scale-95 shadow-[0_0_15px_rgba(147,51,234,0.3)]"
                    >
                        <Icon name="send" />
                    </button>
                </form>
            </div>
        </div>
    );
};
