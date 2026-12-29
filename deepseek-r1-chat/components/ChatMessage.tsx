import React from 'react';
import { Message } from '../types';
import { User, Bot, Copy, Check } from 'lucide-react';

interface ChatMessageProps {
    message: Message;
}

export const ChatMessage: React.FC<ChatMessageProps> = ({ message }) => {
    const isUser = message.role === 'user';
    const [copied, setCopied] = React.useState(false);

    const handleCopy = () => {
        navigator.clipboard.writeText(message.content);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    return (
        <div className={`flex w-full ${isUser ? 'justify-end' : 'justify-start'} mb-6 group animate-fade-in-up`}>
            <div className={`flex max-w-[85%] md:max-w-[75%] ${isUser ? 'flex-row-reverse' : 'flex-row'} gap-3`}>
                {/* Avatar */}
                <div
                    className={`flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center ${
                        isUser ? 'bg-blue-600' : 'bg-emerald-600'
                    } shadow-sm`}
                >
                    {isUser ? <User size={16} className="text-white" /> : <Bot size={16} className="text-white" />}
                </div>

                {/* Bubble */}
                <div
                    className={`relative px-4 py-3 rounded-2xl shadow-sm text-sm md:text-base leading-relaxed overflow-hidden ${
                        isUser
                            ? 'bg-blue-600 text-white rounded-tr-sm'
                            : 'bg-white border border-gray-100 text-gray-800 rounded-tl-sm'
                    }`}
                >
                    {/* Markdown-like formatting simply handled via whitespace styling for robustness */}
                    <div className="markdown-body whitespace-pre-wrap font-normal">
                        {message.content}
                        {message.isStreaming && (
                            <span className="inline-block w-2 h-4 ml-1 align-middle bg-current opacity-70 animate-pulse" />
                        )}
                    </div>

                    {/* Timestamp & Actions */}
                    <div
                        className={`flex items-center mt-2 space-x-2 text-xs ${isUser ? 'text-blue-100 justify-end' : 'text-gray-400 justify-start'}`}
                    >
                        <span>
                            {new Date(message.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                        {!isUser && !message.isStreaming && (
                            <button
                                onClick={handleCopy}
                                className="opacity-0 group-hover:opacity-100 transition-opacity hover:text-gray-600"
                                title="Copy to clipboard"
                            >
                                {copied ? <Check size={12} /> : <Copy size={12} />}
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};
