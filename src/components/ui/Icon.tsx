import React from 'react';

export const Icon: React.FC<{
    name: string;
    type?: 'outlined';
    className?: string;
    style?: React.CSSProperties;
    size?: number;
}> = ({ name, type, className, style, size }) => (
    <span
        className={`${type === 'outlined' ? 'material-icons-outlined' : 'material-icons'} ${className || ''}`}
        style={{ ...style, fontSize: size }}
    >
        {name}
    </span>
);
