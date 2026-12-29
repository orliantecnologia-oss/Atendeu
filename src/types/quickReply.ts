// Quick Reply System Types

export interface QuickReplyCategory {
    id: number;
    name: string;
    icon: string;
    color: string;
    display_order: number;
    created_at: number;
}

export interface QuickReplyMedia {
    id: number;
    reply_id: number;
    type: 'image' | 'video' | 'audio' | 'document';
    file_path: string;
    file_name: string;
    mime_type: string;
    file_size: number;
    created_at: number;
}

export interface QuickReply {
    id: number;
    category_id: number;
    category_name?: string;
    category_icon?: string;
    category_color?: string;
    title: string;
    content: string;
    variables: string[];
    usage_count: number;
    session_id?: string | null;
    media_count?: number;
    media?: QuickReplyMedia[];
    created_at: number;
    updated_at: number;
}

export interface QuickReplyFormData {
    category_id: number;
    title: string;
    content: string;
    variables?: string[];
    session_id?: string | null;
}
