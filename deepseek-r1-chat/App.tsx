import React, { useState, useRef, useEffect } from 'react';
import { sendMessageStream } from './services/geminiService'; // Actually DeepSeek service now
import { Message } from './types';
import { ChatMessage } from './components/ChatMessage';
import { ChatInput } from './components/ChatInput';
import { ApiKeyModal } from './components/ApiKeyModal';
import { MessageSquare, Trash2, Sparkles, KeyRound, LogOut } from 'lucide-react';

const App: React.FC = () => {
    const [messages, setMessages] = useState<Message[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [apiKey, setApiKey] = useState<string | null>(null);
    const messagesEndRef = useRef<HTMLDivElement>(null);

    // Load API key from local storage on mount
    useEffect(() => {
        const storedKey = localStorage.getItem('openrouter_api_key');
        if (storedKey) {
            setApiKey(storedKey);
        }
    }, []);

    const handleSaveApiKey = (key: string) => {
        localStorage.setItem('openrouter_api_key', key);
        setApiKey(key);
    };

    const handleRemoveApiKey = () => {
        if (window.confirm('Disconnect API Key? You will need to enter it again.')) {
            localStorage.removeItem('openrouter_api_key');
            setApiKey(null);
            setMessages([]); // Optional: clear chat on logout
        }
    };

    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    };

    useEffect(() => {
        scrollToBottom();
    }, [messages]);

    const handleClearChat = () => {
        if (window.confirm('Are you sure you want to clear the conversation?')) {
            setMessages([]);
        }
    };

    const handleSendMessage = async (content: string) => {
        if (!apiKey) return;

        // Add user message
        const userMessage: Message = {
            id: Date.now().toString(),
            role: 'user',
            content,
            timestamp: Date.now()
        };

        // Keep history for the API call (excluding the new user message which is added in the service)
        const currentHistory = [...messages];

        setMessages((prev) => [...prev, userMessage]);
        setIsLoading(true);

        // Create placeholder for bot message
        const botMessageId = (Date.now() + 1).toString();
        const botMessagePlaceholder: Message = {
            id: botMessageId,
            role: 'model',
            content: '',
            timestamp: Date.now(),
            isStreaming: true
        };

        setMessages((prev) => [...prev, botMessagePlaceholder]);

        try {
            // Use the new OpenRouter streaming service
            const streamResult = await sendMessageStream(apiKey, currentHistory, content);

            let fullContent = '';

            for await (const chunk of streamResult) {
                if (chunk) {
                    fullContent += chunk;
                    setMessages((prev) =>
                        prev.map((msg) => (msg.id === botMessageId ? { ...msg, content: fullContent } : msg))
                    );
                }
            }

            // Finalize message
            setMessages((prev) => prev.map((msg) => (msg.id === botMessageId ? { ...msg, isStreaming: false } : msg)));
        } catch (error) {
            console.error('Error sending message:', error);
            const errorMessage = error instanceof Error ? error.message : 'Unknown error';

            setMessages((prev) =>
                prev.map((msg) =>
                    msg.id === botMessageId
                        ? { ...msg, content: `Error: ${errorMessage}. Please check your API Key.`, isStreaming: false }
                        : msg
                )
            );

            // If unauthorized, maybe prompt to reset key
            if (errorMessage.includes('401')) {
                alert('API Key appears invalid. Please reset it.');
            }
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <div className="flex flex-col h-screen bg-gray-50 text-gray-900">
            {/* Modal Gatekeeper */}
            {!apiKey && <ApiKeyModal onSave={handleSaveApiKey} />}

            {/* Header */}
            <header className="flex-none h-16 bg-white border-b border-gray-200 flex items-center justify-between px-4 md:px-6 shadow-sm z-10">
                <div className="flex items-center gap-2">
                    <div className="bg-gradient-to-br from-indigo-500 to-purple-500 p-2 rounded-lg">
                        <Sparkles className="text-white w-5 h-5" />
                    </div>
                    <h1 className="text-xl font-semibold tracking-tight text-gray-800">DeepSeek R1</h1>
                </div>

                <div className="flex items-center gap-2">
                    {apiKey && (
                        <button
                            onClick={handleRemoveApiKey}
                            className="p-2 text-gray-500 hover:text-orange-600 hover:bg-orange-50 rounded-lg transition-colors"
                            title="Disconnect API Key"
                        >
                            <LogOut size={20} />
                        </button>
                    )}
                    <button
                        onClick={handleClearChat}
                        className="p-2 text-gray-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                        title="Clear Chat"
                    >
                        <Trash2 size={20} />
                    </button>
                </div>
            </header>

            {/* Main Chat Area */}
            <main className="flex-1 overflow-y-auto p-4 scroll-smooth">
                <div className="max-w-3xl mx-auto flex flex-col min-h-full">
                    {messages.length === 0 ? (
                        <div className="flex-1 flex flex-col items-center justify-center text-center opacity-60 mt-[-10vh]">
                            <div className="bg-white p-6 rounded-full shadow-sm mb-6">
                                <MessageSquare size={48} className="text-indigo-500" />
                            </div>
                            <h2 className="text-2xl font-semibold mb-2">DeepSeek R1 Connected</h2>
                            <p className="text-gray-500 max-w-md">
                                I'm powered by DeepSeek-R1 (0528) via OpenRouter. I excel at reasoning and coding tasks.
                            </p>
                        </div>
                    ) : (
                        <div className="flex flex-col pb-4">
                            {messages.map((msg) => (
                                <ChatMessage key={msg.id} message={msg} />
                            ))}
                            <div ref={messagesEndRef} />
                        </div>
                    )}
                </div>
            </main>

            {/* Input Area */}
            <footer className="flex-none z-10">
                <ChatInput onSend={handleSendMessage} isLoading={isLoading} />
            </footer>
        </div>
    );
};

export default App;
