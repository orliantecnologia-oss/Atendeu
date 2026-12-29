import React from 'react';
import { Icon } from '../ui/Icon';
import type { QuickReply } from '../../types/quickReply';

interface QuickReplyCardProps {
    reply: QuickReply;
    onUse: (reply: QuickReply) => void;
    onEdit?: (reply: QuickReply) => void;
    onDelete?: (id: number) => void;
    compact?: boolean;
}

export const QuickReplyCard: React.FC<QuickReplyCardProps> = ({ reply, onUse, onEdit, onDelete, compact = false }) => {
    const hasMedia = (reply.media_count && reply.media_count > 0) || (reply.media && reply.media.length > 0);

    const mediaTypes = reply.media
        ? Array.from(new Set(reply.media.map(m => m.type)))
        : [];

    const mediaIcons: Record<string, string> = {
        image: 'image',
        video: 'videocam',
        audio: 'music_note',
        document: 'description'
    };

    return (
        <button
            onClick={() => onUse(reply)}
            className="w-full text-left p-3 bg-white dark:bg-[#2a3942] border border-gray-200 dark:border-gray-700 rounded-lg hover:shadow-lg hover:scale-[1.02] active:scale-[0.98] transition-all duration-200 group"
        >
            {/* Header */}
            <div className="flex items-start justify-between gap-2 mb-2">
                <div className="flex items-center gap-2 flex-1 min-w-0 flex-wrap">
                    {/* Bot Badge */}
                    {reply.session_id && (
                        <div className="flex items-center gap-1 px-2 py-0.5 bg-blue-100 dark:bg-blue-900/30 rounded text-xs font-bold text-blue-600 dark:text-blue-300 shrink-0 border border-blue-200 dark:border-blue-800">
                            <Icon name="smart_toy" size={14} />
                            {!compact && <span>Bot Específico</span>}
                        </div>
                    )}

                    {/* Category Badge */}
                    <div
                        className="flex items-center gap-1 px-2 py-0.5 rounded text-xs font-bold shrink-0"
                        style={{
                            backgroundColor: `${reply.category_color || '#6B7280'}15`,
                            color: reply.category_color || '#6B7280'
                        }}
                    >
                        <Icon name={reply.category_icon || 'folder'} size={14} />
                        {!compact && <span>{reply.category_name}</span>}
                    </div>

                    {/* Usage Count */}
                    {reply.usage_count > 0 && (
                        <div className="flex items-center gap-1 px-2 py-0.5 bg-gray-100 dark:bg-gray-800 rounded text-xs font-bold text-gray-600 dark:text-gray-300 shrink-0">
                            <Icon name="trending_up" size={12} />
                            <span>{reply.usage_count}x</span>
                        </div>
                    )}
                </div>
            </div>

            {/* Title */}
            <h4 className="font-bold text-sm text-gray-800 dark:text-gray-100 mb-1 line-clamp-2 leading-tight">
                {reply.title}
            </h4>

            {/* Content Preview */}
            {!compact && (
                <p className="text-xs text-gray-500 dark:text-gray-400 line-clamp-2 mb-2">
                    {reply.content.substring(0, 100)}
                    {reply.content.length > 100 && '...'}
                </p>
            )}

            {/* Footer */}
            <div className="flex items-center justify-between gap-2">
                {/* Media & Variables Badges */}
                <div className="flex items-center gap-1.5">
                    {hasMedia && mediaTypes.map(type => (
                        <div
                            key={type}
                            className="flex items-center gap-1 px-1.5 py-0.5 bg-blue-50 dark:bg-blue-900/20 rounded text-xs text-blue-600 dark:text-blue-400"
                            title={type}
                        >
                            <Icon name={mediaIcons[type] || 'attach_file'} size={12} />
                        </div>
                    ))}

                    {reply.variables && reply.variables.length > 0 && (
                        <div
                            className="flex items-center gap-1 px-1.5 py-0.5 bg-purple-50 dark:bg-purple-900/20 rounded text-xs text-purple-600 dark:text-purple-400"
                            title={`Variáveis: ${reply.variables.join(', ')}`}
                        >
                            <Icon name="code" size={12} />
                            <span>{reply.variables.length}</span>
                        </div>
                    )}
                </div>

                {/* Use Button and Actions */}
                <div className="flex items-center gap-2">
                    {onEdit && onDelete && !compact && (
                        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                            <div
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onEdit(reply);
                                }}
                                className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded text-gray-500 hover:text-blue-500 transition-colors"
                            >
                                <Icon name="edit" size={14} />
                            </div>
                            <div
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onDelete(reply.id);
                                }}
                                className="p-1 hover:bg-gray-100 dark:hover:bg-gray-700 rounded text-gray-500 hover:text-red-500 transition-colors"
                            >
                                <Icon name="delete" size={14} />
                            </div>
                        </div>
                    )}
                    <div className="flex items-center gap-1 text-primary text-xs font-bold opacity-0 group-hover:opacity-100 transition-opacity">
                        <span>Usar</span>
                        <Icon name="arrow_forward" size={14} />
                    </div>
                </div>
            </div>
        </button>
    );
};
