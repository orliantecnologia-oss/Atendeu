import React, { useState, useEffect, useRef } from 'react';
import { authFetch, getApiUrl, readError } from '../../services/api';
import { useSocket } from '../../hooks/useSocket';
import { useToast } from '../../contexts/ToastContext';
import { Icon } from '../ui/Icon';
import { QuickReplySidebar } from './QuickReplySidebar';
import { ContactPanel } from './ContactPanel';
import { takeRequestedChat } from '../../utils/openChat';
import type { QuickReply } from '../../types/quickReply';

// Types
interface Session {
    id: string;
    name: string;
    status: {
        connected: boolean;
        qr: string | null;
    };
    config: any;
}

interface ChatPreview {
    chat_id: string;
    name: string;
    profile_pic_url: string;
    bot_paused: number;
    last_update: number;
    last_message: string;
    last_message_time: number;
}

interface Message {
    id: number;
    role: 'user' | 'assistant';
    content: string;
    timestamp: number;
}

export const LiveChat: React.FC = () => {
    // --- Session State ---
    const [sessions, setSessions] = useState<Session[]>([]);
    const [requested] = useState(takeRequestedChat);
    const [showContact, setShowContact] = useState(false);
    const [selectedSessionId, setSelectedSessionId] = useState<string | null>(requested?.sessionId ?? null);
    const [loadingSessions, setLoadingSessions] = useState(true);

    // --- Chat State ---
    const [chats, setChats] = useState<ChatPreview[]>([]);
    const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
    const [messages, setMessages] = useState<Message[]>([]);
    const [loadingChats, setLoadingChats] = useState(false);
    const [loadingMsgs, setLoadingMsgs] = useState(false);

    // --- Input & Media State ---
    const [inputValue, setInputValue] = useState('');
    const [isRecording, setIsRecording] = useState(false);
    const [isSending, setIsSending] = useState(false);

    // Refs
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const chatDropdownRef = useRef<HTMLDivElement>(null);
    const botDropdownRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const mediaRecorderRef = useRef<MediaRecorder | null>(null);
    const audioChunksRef = useRef<Blob[]>([]);

    const { showToast } = useToast();
    const [copilot, setCopilot] = useState<{ summary: string; suggestion: string; nextStep: string } | null>(null);
    const [loadingCopilot, setLoadingCopilot] = useState(false);
    const selectedChatRef = useRef(selectedChatId);
    selectedChatRef.current = selectedChatId;

    const askCopilot = async () => {
        const chatId = selectedChatId;
        setLoadingCopilot(true);
        try {
            const res = await authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/chats/${chatId}/copilot`), {
                method: 'POST'
            });
            if (!res.ok) throw new Error(await readError(res, 'O copiloto não respondeu.'));
            const data = await res.json();
            // O atendente pode ter trocado de conversa enquanto a IA pensava.
            if (selectedChatRef.current === chatId) setCopilot(data);
        } catch (error) {
            showToast(error instanceof Error ? error.message : 'Falha de conexão.', 'error', 6000);
        } finally {
            setLoadingCopilot(false);
        }
    };

    // --- UI State ---
    const [isChatSelectorOpen, setIsChatSelectorOpen] = useState(false);
    const [isBotSelectorOpen, setIsBotSelectorOpen] = useState(false);
    const [isQuickReplySidebarOpen, setIsQuickReplySidebarOpen] = useState(true);

    // 1. Initial Load & Socket (Sessions)
    // 1. Initial Load & Socket (Sessions)
    const fetchSessions = async () => {
        try {
            const res = await authFetch(getApiUrl('/api/sessions'));
            if (res.ok) {
                const data: Session[] = await res.json();
                setSessions(data);
                setLoadingSessions(false);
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
    }, []);

    useSocket({
        events: {
            sessions: (data: Session[]) => {
                setSessions(data);
                setLoadingSessions(false);
                // Auto-select first bot if none selected
                if (data.length > 0 && !selectedSessionId) {
                    setSelectedSessionId(data[0].id);
                }
            },
            configUpdated: ({ sessionId, config }: any) => {
                setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, ...config } : s)));
            }
        }
    });

    // 2. Load Chats when Session Changes
    const loadChats = async () => {
        if (!selectedSessionId) return;
        setLoadingChats(true);
        try {
            const res = await authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/chats`));
            if (res.ok) {
                setChats(await res.json());
            }
        } catch (error) {
            console.error('Error loading chat list:', error);
        } finally {
            setLoadingChats(false);
        }
    };

    useEffect(() => {
        if (selectedSessionId) {
            loadChats();
            setSelectedChatId(requested?.sessionId === selectedSessionId ? requested.chatId : null);
        }
        const interval = setInterval(() => {
            if (selectedSessionId) loadChats();
        }, 5000);
        return () => clearInterval(interval);
    }, [selectedSessionId, requested]);

    // 3. Load Messages when Chat Changes
    useEffect(() => {
        setCopilot(null);
        setShowContact(false);
        setMessages([]);
        if (!selectedSessionId || !selectedChatId) return;
        let active = true;

        const fetchMessages = async () => {
            try {
                const res = await authFetch(
                    getApiUrl(`/api/sessions/${selectedSessionId}/chats/${selectedChatId}/messages`)
                );
                if (res.ok) {
                    const data: Message[] = await res.json();
                    if (!active) return;
                    // Rola só quando chega mensagem, para não atrapalhar quem está lendo o histórico.
                    setMessages((prev) => {
                        if (prev.at(-1)?.timestamp !== data.at(-1)?.timestamp) setTimeout(scrollToBottom, 100);
                        return data;
                    });
                }
            } catch (error) {
                console.error('Error loading messages:', error);
            } finally {
                setLoadingMsgs(false);
            }
        };

        fetchMessages();
        const interval = setInterval(fetchMessages, 3000);
        return () => {
            active = false;
            clearInterval(interval);
        };
    }, [selectedSessionId, selectedChatId]);

    // --- Pending File State ---
    const [pendingFile, setPendingFile] = useState<File | null>(null);
    const [isPttUpload, setIsPttUpload] = useState(true); // Default valid for audio

    // --- Sending Logic ---
    const handleSendMessage = async (text: string | null, file: File | null = null, ptt = false) => {
        if ((!text && !file) || !selectedSessionId || !selectedChatId) return;

        setIsSending(true);

        // Clear pending if any
        if (file) {
            setPendingFile(null);
        }

        // Optimistic Update
        const tempId = Date.now();
        const safeContent = text || (ptt ? '🎤 Áudio Enviado' : file ? `📎 Arquivo: ${file.name}` : '...');
        const optimisticMsg: Message = {
            id: tempId,
            role: 'assistant',
            content: safeContent,
            timestamp: Date.now()
        };
        setMessages((prev) => [...prev, optimisticMsg]);
        setInputValue('');
        setTimeout(scrollToBottom, 50);

        try {
            const formData = new FormData();
            if (file) {
                formData.append('type', ptt ? 'audio' : getFileType(file));
                if (text) formData.append('caption', text);
                if (ptt) formData.append('ptt', 'true');
                formData.append('file', file);
            } else if (text) {
                formData.append('type', 'text');
                formData.append('text', text);
            }

            const res = await authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/chats/${selectedChatId}/send`), {
                method: 'POST',
                body: formData
            });
            if (!res.ok) throw new Error(await readError(res, 'Não foi possível enviar a mensagem.'));
        } catch (error) {
            // Devolve o conteúdo ao atendente em vez de fingir que foi enviado.
            setMessages((prev) => prev.filter((m) => m.id !== tempId));
            if (text) setInputValue((current) => current || text);
            if (file && !ptt) setPendingFile(file);
            showToast(error instanceof Error ? error.message : 'Falha de conexão.', 'error', 6000);
        } finally {
            setIsSending(false);
        }
    };

    const getFileType = (file: File) => {
        if (file.type.startsWith('image/')) return 'image';
        if (file.type.startsWith('video/')) return 'video';
        if (file.type.startsWith('audio/')) return 'audio';
        return 'document';
    };

    const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files[0]) {
            setPendingFile(e.target.files[0]);
            // Reset PTT check for new file (default true if audio)
            setIsPttUpload(true);
        }
    };

    const cancelPendingFile = () => {
        setPendingFile(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
    };

    const startRecording = async () => {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const recorder = new MediaRecorder(stream);
            mediaRecorderRef.current = recorder;
            audioChunksRef.current = [];

            recorder.ondataavailable = (e) => audioChunksRef.current.push(e.data);
            recorder.onstop = () => {
                const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm;codecs=opus' });
                const audioFile = new File([audioBlob], 'voice_message.webm', { type: 'audio/webm;codecs=opus' });
                handleSendMessage(null, audioFile, true);

                stream.getTracks().forEach((t) => t.stop());
            };

            recorder.start();
            setIsRecording(true);
        } catch (e) {
            console.error('Mic Error:', e);
            alert('Erro ao acessar o microfone. Verifique as permissões.');
        }
    };

    const stopRecording = () => {
        mediaRecorderRef.current?.stop();
        setIsRecording(false);
    };

    // Quick Reply Handler
    const handleUseQuickReply = async (reply: QuickReply) => {
        if (!selectedSessionId || !selectedChatId) return;

        // Parse variables - get chat/lead data
        const selectedChatData = chats.find(c => c.chat_id === selectedChatId);
        const context: Record<string, string> = {
            nome: selectedChatData?.name || '',
            telefone: selectedChatId.split('@')[0] || '',
            bot: sessions.find(s => s.id === selectedSessionId)?.name || '',
            hora: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
            data: new Date().toLocaleDateString('pt-BR'),
        };

        // Replace variables in content manually (simple version)
        let parsedContent = reply.content;
        Object.keys(context).forEach(key => {
            const regex = new RegExp(`\\{${key}\\}`, 'g');
            parsedContent = parsedContent.replace(regex, context[key]);
        });

        // Set text content
        setInputValue(parsedContent);

        // Handle Media Attachment
        if (reply.media && reply.media.length > 0) {
            const media = reply.media[0]; // Take first media for now
            try {
                // Fetch the file from backend storage
                const res = await authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/quick-replies/${media.id}/file`));
                if (res.ok) {
                    const blob = await res.blob();
                    const file = new File([blob], media.file_name, { type: media.mime_type });
                    setPendingFile(file);

                    // Auto-set PTT if it was an audio file originally (optional, safest to default based on type)
                    setIsPttUpload(media.type === 'audio');
                } else {
                    console.error('Failed to fetch media:', media.file_name);
                }
            } catch (err) {
                console.error('Error attaching media:', err);
            }
        }
    };

    // Helpers
    const scrollToBottom = () => {
        // @ts-ignore
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    };

    const toggleBotPause = async (currentState: number) => {
        if (!selectedSessionId || !selectedChatId) return;
        const newState = currentState === 1 ? false : true;

        // Optimistic
        setChats((prev) =>
            prev.map((c) => (c.chat_id === selectedChatId ? { ...c, bot_paused: newState ? 1 : 0 } : c))
        );

        try {
            await authFetch(getApiUrl(`/api/sessions/${selectedSessionId}/chats/${selectedChatId}/toggle-bot`), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ paused: newState })
            });
        } catch (error) {
            console.error('Error toggling bot:', error);
            loadChats();
        }
    };

    // Click Outside
    useEffect(() => {
        function handleClickOutside(event: MouseEvent) {
            if (chatDropdownRef.current && !chatDropdownRef.current.contains(event.target as Node)) {
                setIsChatSelectorOpen(false);
            }
            if (botDropdownRef.current && !botDropdownRef.current.contains(event.target as Node)) {
                setIsBotSelectorOpen(false);
            }
        }
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const selectedSession = sessions.find((s) => s.id === selectedSessionId);
    const selectedChat = chats.find((c) => c.chat_id === selectedChatId);

    // --- RENDER ---
    return (
        <div className="flex h-[calc(100vh-6rem)] bg-[#efe7dd] dark:bg-[#0b141a] rounded-2xl shadow-xl overflow-hidden animate-fade-in relative border border-gray-100 dark:border-gray-800">
            {/* Background Pattern */}
            <div
                className="absolute inset-0 opacity-5 dark:opacity-5 pointer-events-none z-0"
                style={{
                    backgroundImage:
                        'url("https://user-images.githubusercontent.com/15075759/28719144-86dc0f70-73b1-11e7-911d-60d70fcded21.png")'
                }}
            ></div>

            {/* Main Content Container */}
            <div className="flex-1 flex flex-col w-full h-full z-10 relative">
                {/* === SUPER HEADER === */}
                <div className="bg-white dark:bg-[#202c33] px-4 py-3 flex items-center justify-between shadow-sm border-b border-gray-200 dark:border-gray-800 z-50">
                    <div className="flex items-center gap-4">
                        {/* BOT SELECTOR */}
                        <div className="relative" ref={botDropdownRef}>
                            <button
                                onClick={() => setIsBotSelectorOpen(!isBotSelectorOpen)}
                                className={`flex items-center gap-2 px-3 py-2 rounded-lg transition-all border ${isBotSelectorOpen
                                    ? 'bg-primary/10 border-primary/30 text-primary'
                                    : 'bg-gray-50 dark:bg-gray-800 border-transparent hover:bg-gray-100'
                                    }`}
                            >
                                <Icon
                                    name="smart_toy"
                                    className={isBotSelectorOpen ? 'text-primary' : 'text-gray-500'}
                                />
                                <div className="text-left hidden md:block">
                                    <span className="block text-[10px] text-gray-400 font-bold uppercase tracking-wider">
                                        Bot Ativo
                                    </span>
                                    <span className="block text-sm font-bold text-gray-700 dark:text-gray-200 leading-tight">
                                        {selectedSession ? selectedSession.name || 'Bot sem nome' : 'Selecione...'}
                                    </span>
                                </div>
                                <Icon name="expand_more" className="text-gray-400" size={16} />
                            </button>

                            {/* Dropdown */}
                            {isBotSelectorOpen && (
                                <div className="absolute top-full left-0 mt-2 w-64 bg-white dark:bg-[#2a3942] rounded-xl shadow-xl border border-gray-100 dark:border-gray-700 overflow-hidden animate-fade-in">
                                    <div className="p-2 bg-gray-50 dark:bg-[#202c33] border-b border-gray-100 dark:border-gray-700">
                                        <h4 className="text-xs font-bold text-gray-500 uppercase">Seus Bots</h4>
                                    </div>
                                    <div className="max-h-60 overflow-y-auto">
                                        {sessions.map((s) => (
                                            <button
                                                key={s.id}
                                                onClick={() => {
                                                    setSelectedSessionId(s.id);
                                                    setIsBotSelectorOpen(false);
                                                }}
                                                className={`w-full flex items-center justify-between p-3 hover:bg-gray-50 dark:hover:bg-[#202c33] transition-colors border-b border-gray-50 last:border-0 ${selectedSessionId === s.id ? 'bg-blue-50 dark:bg-[#202c33]/50' : ''
                                                    }`}
                                            >
                                                <div className="flex items-center gap-2">
                                                    <div
                                                        className={`w-2 h-2 rounded-full ${s.status.connected ? 'bg-green-500' : 'bg-red-500'}`}
                                                    />
                                                    <span className="text-sm font-medium text-gray-700 dark:text-gray-200">
                                                        {s.name || s.id}
                                                    </span>
                                                </div>
                                                {selectedSessionId === s.id && (
                                                    <Icon name="check" className="text-primary text-xs" />
                                                )}
                                            </button>
                                        ))}
                                        {sessions.length === 0 && (
                                            <div className="p-4 text-center text-xs text-gray-400">
                                                Nenhum bot encontrado.
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className="h-8 w-px bg-gray-200 dark:bg-gray-700 hidden md:block"></div>

                        {/* CHAT SELECTOR */}
                        <div className="relative" ref={chatDropdownRef}>
                            <button
                                onClick={() => selectedSessionId && setIsChatSelectorOpen(!isChatSelectorOpen)}
                                disabled={!selectedSessionId}
                                className={`flex items-center gap-3 p-2 rounded-lg transition-colors group ${!selectedSessionId ? 'opacity-50 cursor-not-allowed' : 'hover:bg-gray-100 dark:hover:bg-gray-700'}`}
                            >
                                <div className="w-9 h-9 rounded-full bg-gray-200 dark:bg-gray-600 flex items-center justify-center overflow-hidden border border-gray-100 dark:border-gray-600">
                                    {selectedChat?.profile_pic_url ? (
                                        <img
                                            src={selectedChat.profile_pic_url}
                                            alt=""
                                            className="w-full h-full object-cover"
                                        />
                                    ) : (
                                        <Icon
                                            name={selectedChat ? 'person' : 'forum'}
                                            className="text-gray-400 dark:text-gray-300"
                                        />
                                    )}
                                </div>

                                <div className="text-left">
                                    <h3 className="font-bold text-gray-800 dark:text-gray-100 flex items-center gap-2 text-sm">
                                        {selectedChat
                                            ? selectedChat.name || selectedChat.chat_id.split('@')[0]
                                            : 'Selecione uma Conversa'}
                                        <Icon
                                            name="expand_more"
                                            className={`text-gray-400 transition-transform ${isChatSelectorOpen ? 'rotate-180' : ''}`}
                                            size={16}
                                        />
                                    </h3>
                                    {selectedChat && (
                                        <span className="text-[10px] text-gray-500 dark:text-gray-400 block -mt-0.5">
                                            {selectedChat.bot_paused ? '⚠️ Bot Pausado' : '🤖 Bot Ativo'}
                                        </span>
                                    )}
                                </div>
                            </button>

                            {/* Dropdown */}
                            {isChatSelectorOpen && (
                                <div className="absolute top-full left-0 mt-2 w-80 max-h-[400px] overflow-y-auto bg-white dark:bg-[#2a3942] rounded-xl shadow-2xl border border-gray-100 dark:border-gray-700 z-50 animate-fade-in custom-scrollbar">
                                    <div className="p-3 border-b border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-[#202c33]">
                                        <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                                            Atendimentos ({chats.length})
                                        </h4>
                                    </div>
                                    {chats.length === 0 ? (
                                        <div className="p-8 text-center text-gray-400 text-sm">
                                            <Icon name="inbox" className="mx-auto mb-2 opacity-30" size={24} />
                                            Nenhuma conversa encontrada.
                                        </div>
                                    ) : (
                                        chats.map((chat) => (
                                            <button
                                                key={chat.chat_id}
                                                onClick={() => {
                                                    setSelectedChatId(chat.chat_id);
                                                    setIsChatSelectorOpen(false);
                                                }}
                                                className={`w-full flex items-center gap-3 p-3 hover:bg-gray-50 dark:hover:bg-[#202c33] transition-colors border-b border-gray-50 dark:border-gray-700 last:border-0 ${selectedChatId === chat.chat_id
                                                    ? 'bg-blue-50 dark:bg-[#202c33]/50'
                                                    : ''
                                                    }`}
                                            >
                                                <div className="w-10 h-10 rounded-full bg-gray-200 dark:bg-gray-600 flex-shrink-0 overflow-hidden relative">
                                                    {chat.profile_pic_url ? (
                                                        <img
                                                            src={chat.profile_pic_url}
                                                            alt=""
                                                            className="w-full h-full object-cover"
                                                        />
                                                    ) : (
                                                        <Icon name="person" className="m-auto text-gray-400" />
                                                    )}
                                                    {chat.bot_paused === 1 && (
                                                        <div className="absolute bottom-0 right-0 bg-white rounded-full p-0.5 shadow-sm">
                                                            <Icon
                                                                name="pause_circle"
                                                                className="text-amber-500 text-[10px]"
                                                            />
                                                        </div>
                                                    )}
                                                </div>
                                                <div className="text-left flex-1 min-w-0">
                                                    <div className="flex justify-between items-center">
                                                        <span className="font-bold text-sm text-gray-800 dark:text-gray-100 truncate">
                                                            {chat.name || chat.chat_id.split('@')[0]}
                                                        </span>
                                                        <span className="text-[10px] text-gray-400">
                                                            {new Date(chat.last_update).toLocaleTimeString([], {
                                                                hour: '2-digit',
                                                                minute: '2-digit'
                                                            })}
                                                        </span>
                                                    </div>
                                                    <p className="text-xs text-gray-500 truncate mt-0.5">
                                                        {chat.last_message || '...'}
                                                    </p>
                                                </div>
                                            </button>
                                        ))
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* ACTIONS */}
                    <div className="flex items-center gap-2">
                        {selectedChat && (
                            <button
                                onClick={() => toggleBotPause(selectedChat.bot_paused)}
                                className={`px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 transition-all shadow-sm border ${selectedChat.bot_paused
                                    ? 'bg-green-600 hover:bg-green-700 text-white border-green-700 shadow-green-500/20'
                                    : 'bg-white dark:bg-[#2a3942] text-amber-600 border-amber-200 dark:border-amber-900 hover:bg-amber-50 dark:hover:bg-[#202c33]'
                                    }`}
                            >
                                {selectedChat.bot_paused ? (
                                    <>
                                        {' '}
                                        <Icon name="play_arrow" /> Retomar Bot{' '}
                                    </>
                                ) : (
                                    <>
                                        {' '}
                                        <Icon name="pause" /> Intervir (Pausar){' '}
                                    </>
                                )}
                            </button>
                        )}
                        {selectedChat && (
                            <button
                                onClick={() => setShowContact(!showContact)}
                                aria-pressed={showContact}
                                title="Memória e dados do contato"
                                aria-label="Memória e dados do contato"
                                className={`p-2 rounded-lg transition-colors ${showContact ? 'bg-primary/10 text-primary' : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-200'}`}
                            >
                                <Icon name="contact_page" />
                            </button>
                        )}
                        <button
                            onClick={() => setIsQuickReplySidebarOpen(!isQuickReplySidebarOpen)}
                            className={`p-2 rounded-lg transition-colors ${isQuickReplySidebarOpen
                                ? 'bg-primary/10 text-primary'
                                : 'text-gray-400 hover:text-gray-600 dark:hover:text-gray-200'
                                }`}
                            title="Respostas Rápidas"
                        >
                            <Icon name="bolt" />
                        </button>
                    </div>
                </div>

                {/* 3. MESSAGES AREA */}
                {selectedChat ? (
                    <div className="flex-1 overflow-y-auto w-full p-4 md:p-8 space-y-4 custom-scrollbar">
                        {messages.length === 0 && (
                            <div className="flex flex-col items-center justify-center py-10 opacity-50">
                                <Icon name="history" className="text-4xl mb-2 text-gray-300" />
                                <p className="text-gray-400 text-sm">Histórico vazio ou carregando...</p>
                            </div>
                        )}

                        {messages.map((msg, idx) => (
                            <div
                                key={idx}
                                className={`flex w-full ${msg.role === 'assistant' ? 'justify-start' : 'justify-end'}`}
                            >
                                <div
                                    className={`relative max-w-[85%] md:max-w-[60%] p-3 rounded-lg shadow-sm text-sm ${msg.role === 'assistant'
                                        ? 'bg-white dark:bg-[#202c33] text-gray-800 dark:text-gray-100 rounded-tl-none border border-gray-100 dark:border-transparent'
                                        : 'bg-[#d9fdd3] dark:bg-[#005c4b] text-gray-900 dark:text-white rounded-tr-none'
                                        }`}
                                >
                                    <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                                    <span
                                        className={`text-[10px] block text-right mt-1 font-medium ${msg.role === 'assistant' ? 'text-gray-400' : 'text-green-800/60 dark:text-green-200/60'}`}
                                    >
                                        {new Date(msg.timestamp).toLocaleTimeString([], {
                                            hour: '2-digit',
                                            minute: '2-digit'
                                        })}
                                        {msg.role === 'assistant' && ' 🤖'}
                                    </span>
                                </div>
                            </div>
                        ))}
                        {/* @ts-ignore */}
                        <div ref={messagesEndRef} />
                    </div>
                ) : (
                    /* EMPTY STATE */
                    <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-gray-400 h-full">
                        <div className="w-24 h-24 rounded-full bg-gray-100 dark:bg-[#202c33] flex items-center justify-center mb-6 shadow-inner">
                            <Icon name="chat_bubble_outline" className="text-4xl opacity-30" />
                        </div>
                        <h3 className="text-lg font-bold text-gray-600 dark:text-gray-300 mb-2">
                            {!selectedSessionId ? 'Selecione um Bot' : 'Selecione uma conversa'}
                        </h3>
                        <p className="max-w-md text-sm text-gray-400">
                            {!selectedSessionId
                                ? 'Use o menu "Selecione..." no topo esquerdo para escolher qual bot monitorar.'
                                : 'Use o menu de conversas para ver o histórico e interagir.'}
                        </p>
                    </div>
                )}

                {/* 4. INPUT AREA */}
                {selectedChat && (
                    <div className="p-3 bg-white dark:bg-[#1f2c34] border-t border-gray-200 dark:border-gray-800 flex flex-col z-20">
                        {copilot && (
                            <div className="mb-2 p-3 rounded-lg border border-violet-200 dark:border-violet-900 bg-violet-50 dark:bg-violet-950/40 text-sm text-gray-800 dark:text-gray-100">
                                <div className="flex items-start justify-between gap-3">
                                    <p>
                                        <strong>Resumo:</strong> {copilot.summary}
                                    </p>
                                    <button onClick={() => setCopilot(null)} aria-label="Fechar copiloto" className="text-gray-500">
                                        <Icon name="close" size={18} />
                                    </button>
                                </div>
                                {copilot.nextStep && (
                                    <p className="mt-1">
                                        <strong>Próximo passo:</strong> {copilot.nextStep}
                                    </p>
                                )}
                                {copilot.suggestion && (
                                    <div className="mt-2 flex items-end justify-between gap-3">
                                        <p className="whitespace-pre-wrap italic">{copilot.suggestion}</p>
                                        <button
                                            onClick={() => {
                                                setInputValue(copilot.suggestion);
                                                setCopilot(null);
                                            }}
                                            className="shrink-0 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold"
                                        >
                                            Usar resposta
                                        </button>
                                    </div>
                                )}
                            </div>
                        )}

                        {/* FILE PREVIEW AREA */}
                        {pendingFile && (
                            <div className="mb-2 p-3 bg-gray-50 dark:bg-[#0b1120] rounded-lg border border-gray-200 dark:border-gray-700 flex items-center justify-between animate-slide-up">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 bg-primary/10 rounded-lg flex items-center justify-center text-primary">
                                        <Icon
                                            name={
                                                getFileType(pendingFile) === 'image'
                                                    ? 'image'
                                                    : getFileType(pendingFile) === 'audio'
                                                        ? 'music_note'
                                                        : 'description'
                                            }
                                            size={24}
                                        />
                                    </div>
                                    <div>
                                        <p className="font-bold text-gray-800 dark:text-gray-200 text-sm truncate max-w-[200px]">
                                            {pendingFile.name}
                                        </p>
                                        <p className="text-xs text-gray-500">
                                            {(pendingFile.size / 1024).toFixed(1)} KB
                                        </p>
                                    </div>
                                </div>

                                <div className="flex items-center gap-4">
                                    {getFileType(pendingFile) === 'audio' && (
                                        <div className="flex items-center gap-2 mr-2">
                                            <input
                                                type="checkbox"
                                                id="ptt-toggle"
                                                checked={isPttUpload}
                                                onChange={(e) => setIsPttUpload(e.target.checked)}
                                                className="w-4 h-4 text-primary rounded border-gray-300 focus:ring-primary cursor-pointer"
                                            />
                                            <label
                                                htmlFor="ptt-toggle"
                                                className="text-xs font-bold text-gray-700 dark:text-gray-300 cursor-pointer flex items-center gap-1"
                                            >
                                                <Icon name="mic" size={14} /> Enviar como Nota de Voz
                                            </label>
                                        </div>
                                    )}

                                    <button
                                        onClick={cancelPendingFile}
                                        className="p-1.5 hover:bg-gray-200 dark:hover:bg-gray-700 rounded-full text-gray-500 transition-colors"
                                    >
                                        <Icon name="close" size={18} />
                                    </button>
                                </div>
                            </div>
                        )}

                        <div className="flex gap-4 items-end">
                            {/* Hidden File Input */}
                            <input type="file" ref={fileInputRef} className="hidden" onChange={handleFileSelect} />

                            <div className="flex gap-2 mb-1.5">
                                <button
                                    onClick={askCopilot}
                                    disabled={loadingCopilot}
                                    className={`p-2 text-violet-600 hover:text-violet-800 dark:text-violet-400 transition-colors ${loadingCopilot ? 'animate-pulse' : ''}`}
                                    title="Copiloto: resumir a conversa e sugerir resposta"
                                    aria-label="Copiloto"
                                >
                                    <Icon name="auto_awesome" size={24} />
                                </button>
                                <button
                                    onClick={() => fileInputRef.current?.click()}
                                    disabled={!selectedChat.bot_paused}
                                    className={`p-2 transition-colors ${!selectedChat.bot_paused
                                        ? 'text-gray-300 cursor-not-allowed'
                                        : 'text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200'
                                        }`}
                                    title="Anexar (Imagem, Vídeo, Áudio)"
                                >
                                    <Icon name="attach_file" size={24} />
                                </button>
                            </div>

                            <div className="flex-1 bg-white dark:bg-[#2a3942] rounded-lg border border-gray-200 dark:border-gray-700 focus-within:border-primary/50 transition-colors">
                                <textarea
                                    value={inputValue}
                                    onChange={(e) => setInputValue(e.target.value)}
                                    className="w-full bg-transparent border-none outline-none resize-none px-4 py-3 text-sm max-h-32 text-gray-800 dark:text-gray-100 scrollbar-none placeholder-gray-400"
                                    placeholder={
                                        selectedChat.bot_paused
                                            ? 'Digite sua resposta...'
                                            : 'Pause o bot para responder'
                                    }
                                    rows={1}
                                    disabled={!selectedChat.bot_paused}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter' && !e.shiftKey) {
                                            e.preventDefault();
                                            handleSendMessage(inputValue);
                                        }
                                    }}
                                />
                            </div>

                            <div className="mb-1">
                                {inputValue || pendingFile ? (
                                    <button
                                        onClick={() =>
                                            handleSendMessage(
                                                inputValue, // Pass input value (text) even with file
                                                pendingFile,
                                                Boolean(isPttUpload && pendingFile && getFileType(pendingFile) === 'audio')
                                            )
                                        }
                                        disabled={!selectedChat.bot_paused || isSending}
                                        className="p-3 rounded-full shadow-lg bg-[#00a884] hover:bg-[#008f6f] text-white transition-transform hover:scale-105 active:scale-95 flex items-center justify-center animate-scale-in"
                                    >
                                        <Icon name="send" size={22} />
                                    </button>
                                ) : (
                                    <button
                                        onMouseDown={startRecording}
                                        onMouseUp={stopRecording}
                                        onMouseLeave={() => isRecording && stopRecording()}
                                        disabled={!selectedChat.bot_paused}
                                        className={`p-3 rounded-full shadow-lg transition-all flex items-center justify-center ${!selectedChat.bot_paused
                                            ? 'bg-gray-200 dark:bg-gray-700 text-gray-400 cursor-not-allowed'
                                            : isRecording
                                                ? 'bg-red-500 hover:bg-red-600 text-white animate-pulse scale-110'
                                                : 'bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-300 dark:hover:bg-gray-600'
                                            }`}
                                    >
                                        <Icon name="mic" size={22} />
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {showContact && selectedSessionId && selectedChat && (
                <ContactPanel
                    key={selectedChat.chat_id}
                    sessionId={selectedSessionId}
                    chatId={selectedChat.chat_id}
                    name={selectedChat.name || selectedChat.chat_id.split('@')[0]}
                    onClose={() => setShowContact(false)}
                    onErased={() => {
                        setSelectedChatId(null);
                        loadChats();
                    }}
                />
            )}

            {/* Quick Reply Sidebar */}
            <QuickReplySidebar
                isOpen={isQuickReplySidebarOpen}
                onClose={() => setIsQuickReplySidebarOpen(false)}
                selectedSessionId={selectedSessionId}
                selectedChatId={selectedChatId}
                onUseReply={handleUseQuickReply}
                onOpenManager={() => {
                    // Dispatchar evento customizado para mudar tab no App
                    window.dispatchEvent(new CustomEvent('navigate-to-tab', { detail: 'quick-replies' }));
                }}
            />
        </div>
    );
};
