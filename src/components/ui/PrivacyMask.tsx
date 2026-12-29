import React from 'react';
import { usePreferences } from '../../hooks/usePreferences';

interface PrivacyMaskProps {
    children: React.ReactNode;
    className?: string;
    placeholder?: string;
}

export const PrivacyMask: React.FC<PrivacyMaskProps> = ({ children, className = '', placeholder = '••••••' }) => {
    const { preferences } = usePreferences();

    if (preferences.privacyMode) {
        return <span className={`select-none opacity-60 font-mono tracking-widest ${className}`}>{placeholder}</span>;
    }

    return <span className={className}>{children}</span>;
};
