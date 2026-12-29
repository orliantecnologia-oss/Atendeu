import React, { useCallback, useEffect, useState } from 'react';
import { apiDelete, apiFetch, apiPost } from '../../services/api';
import { useToast } from '../../contexts/ToastContext';
import { ConfirmModal } from '../ui/ConfirmModal';
import { Icon } from '../ui/Icon';
import { inputClass, primaryButton, softButton } from '../ui/SessionPage';

interface Note {
    id: string;
    author: 'ai' | 'human';
    content: string;
    created_at: number;
}

interface ContactPanelProps {
    sessionId: string;
    chatId: string;
    name: string;
    onClose: () => void;
    onErased: () => void;
}

/** Memória do contato e pedidos de privacidade, ao lado da conversa. */
export const ContactPanel: React.FC<ContactPanelProps> = ({ sessionId, chatId, name, onClose, onErased }) => {
    const [notes, setNotes] = useState<Note[]>([]);
    const [draft, setDraft] = useState('');
    const [erasing, setErasing] = useState(false);
    const { showToast } = useToast();
    const base = `/api/sessions/${sessionId}/contacts/${encodeURIComponent(chatId)}`;

    const load = useCallback(() => apiFetch<Note[]>(`${base}/notes`).then(setNotes).catch((error) => showToast(error.message, 'error')), [base, showToast]);
    useEffect(() => {
        load();
    }, [load]);

    const attempt = async (action: () => Promise<unknown>) => {
        try {
            await action();
        } catch (error) {
            showToast((error as Error).message, 'error');
        }
    };

    const add = (e: React.FormEvent) => {
        e.preventDefault();
        attempt(async () => {
            await apiPost(`${base}/notes`, { content: draft });
            setDraft('');
            await load();
        });
    };

    const download = () =>
        attempt(async () => {
            const data = await apiFetch(`${base}/export`);
            const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
            const link = Object.assign(document.createElement('a'), { href: url, download: `dados-${chatId.split('@')[0]}.json` });
            link.click();
            URL.revokeObjectURL(url);
        });

    return (
        <aside aria-label="Dados do contato" className="absolute inset-y-0 right-0 z-[60] w-full max-w-sm bg-white dark:bg-[#202c33] border-l border-gray-200 dark:border-gray-700 shadow-2xl flex flex-col">
            <div className="flex items-center justify-between p-4 border-b border-gray-100 dark:border-gray-700">
                <div className="min-w-0">
                    <h2 className="font-bold text-gray-900 dark:text-white truncate">{name}</h2>
                    <p className="text-xs text-gray-500 dark:text-gray-400">A IA lembra destas anotações em toda conversa.</p>
                </div>
                <button onClick={onClose} aria-label="Fechar dados do contato" className="p-1 text-gray-500">
                    <Icon name="close" />
                </button>
            </div>

            <form onSubmit={add} className="p-4 flex gap-2">
                <input aria-label="Nova anotação" value={draft} maxLength={500} onChange={(e) => setDraft(e.target.value)} placeholder="Ex.: prefere entrega à tarde" className={inputClass} />
                <button disabled={!draft.trim()} className={primaryButton}>
                    Anotar
                </button>
            </form>

            <ul className="flex-1 overflow-y-auto px-4 space-y-2 custom-scrollbar">
                {notes.map((note) => (
                    <li key={note.id} className="flex items-start gap-2 rounded-xl bg-gray-50 dark:bg-[#111b21] p-3 text-sm text-gray-800 dark:text-gray-100">
                        <Icon name={note.author === 'ai' ? 'auto_awesome' : 'person'} size={16} className="text-gray-400 mt-0.5" />
                        <div className="flex-1 min-w-0">
                            <p className="break-words">{note.content}</p>
                            <p className="text-xs text-gray-500 dark:text-gray-400">
                                {note.author === 'ai' ? 'Anotado pela IA' : 'Anotado pela equipe'} em {new Date(note.created_at).toLocaleDateString('pt-BR')}
                            </p>
                        </div>
                        <button
                            aria-label={`Apagar anotação: ${note.content}`}
                            onClick={() => attempt(async () => { await apiDelete(`${base}/notes/${note.id}`); await load(); })}
                            className="text-gray-400 hover:text-red-600"
                        >
                            <Icon name="delete" size={16} />
                        </button>
                    </li>
                ))}
                {!notes.length && <li className="text-sm text-gray-500 dark:text-gray-400 text-center py-6">Nenhuma anotação ainda.</li>}
            </ul>

            <div className="p-4 border-t border-gray-100 dark:border-gray-700 space-y-2">
                <p className="text-xs font-semibold text-gray-500 dark:text-gray-400">Privacidade (LGPD)</p>
                <div className="flex gap-2">
                    <button onClick={download} className={`${softButton} flex-1`}>
                        <Icon name="download" size={16} /> Exportar
                    </button>
                    <button onClick={() => setErasing(true)} className={`${softButton} flex-1 !text-red-600 dark:!text-red-400`}>
                        <Icon name="delete_forever" size={16} /> Apagar
                    </button>
                </div>
            </div>

            <ConfirmModal
                isOpen={erasing}
                onClose={() => setErasing(false)}
                onConfirm={() => attempt(async () => { await apiDelete(base); showToast('Contato apagado.', 'success'); onErased(); })}
                title="Apagar contato"
                message={`Apaga ${name}, a conversa, as anotações e os lembretes. Pedidos e agendamentos ficam sem identificação. O número não recebe mais campanhas. Não dá para desfazer. Os dados só saem das cópias de segurança quando as 7 atuais forem substituídas, uma por dia de uso.`}
                confirmText="Apagar tudo"
                isDangerous
            />
        </aside>
    );
};
