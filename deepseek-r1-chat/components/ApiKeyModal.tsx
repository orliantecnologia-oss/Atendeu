import React, { useState } from 'react';
import { Key, Lock, ArrowRight } from 'lucide-react';

interface ApiKeyModalProps {
    onSave: (key: string) => void;
}

export const ApiKeyModal: React.FC<ApiKeyModalProps> = ({ onSave }) => {
    const [inputKey, setInputKey] = useState('');
    const [error, setError] = useState('');

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!inputKey.trim()) {
            setError('Please enter a valid API Key');
            return;
        }
        if (!inputKey.startsWith('sk-or-')) {
            // OpenRouter keys usually start with sk-or- but we can be lenient or warn
            // Just a gentle hint, not a hard block in case format changes
        }
        onSave(inputKey.trim());
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
            <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden animate-fade-in-up">
                <div className="bg-gradient-to-r from-blue-600 to-indigo-600 p-6 text-center">
                    <div className="mx-auto w-12 h-12 bg-white/20 rounded-full flex items-center justify-center mb-4">
                        <Lock className="text-white w-6 h-6" />
                    </div>
                    <h2 className="text-2xl font-bold text-white">API Configuration</h2>
                    <p className="text-blue-100 text-sm mt-2">Connect to OpenRouter to access DeepSeek R1</p>
                </div>

                <div className="p-6">
                    <form onSubmit={handleSubmit} className="space-y-4">
                        <div>
                            <label className="block text-sm font-medium text-gray-700 mb-1">OpenRouter API Key</label>
                            <div className="relative">
                                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                                    <Key className="h-4 w-4 text-gray-400" />
                                </div>
                                <input
                                    type="password"
                                    value={inputKey}
                                    onChange={(e) => {
                                        setInputKey(e.target.value);
                                        setError('');
                                    }}
                                    className="block w-full pl-10 pr-3 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors text-sm"
                                    placeholder="sk-or-..."
                                />
                            </div>
                            {error && <p className="text-red-500 text-xs mt-1">{error}</p>}
                        </div>

                        <div className="bg-blue-50 p-3 rounded-lg text-xs text-blue-700">
                            <p>
                                Get your key at{' '}
                                <a
                                    href="https://openrouter.ai/keys"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="font-medium underline hover:text-blue-800"
                                >
                                    openrouter.ai/keys
                                </a>
                            </p>
                        </div>

                        <button
                            type="submit"
                            className="w-full flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-medium py-2.5 px-4 rounded-xl transition-all active:scale-[0.98]"
                        >
                            Connect API <ArrowRight size={16} />
                        </button>
                    </form>
                </div>
            </div>
        </div>
    );
};
