import React from 'react';
import { usePreferences } from '../../hooks/usePreferences';

export const Input: React.FC<React.InputHTMLAttributes<HTMLInputElement> & { label?: string }> = ({
    label,
    id,
    className,
    ...props
}) => {
    const { currentThemeColors } = usePreferences();
    return (
        <div className="w-full">
            {label && (
                <label
                    htmlFor={id}
                    className={`block text-xs font-bold uppercase tracking-wider text-[${currentThemeColors.textSecondary}] mb-1.5`}
                >
                    {label}
                </label>
            )}
            <input
                id={id}
                className={`w-full p-2.5 border border-border-color dark:border-dark-border-color rounded-lg bg-card-bg dark:bg-dark-card-bg text-text-color dark:text-dark-text-color font-medium focus:border-primary dark:focus:border-dark-primary focus:ring-2 focus:ring-primary dark:focus:ring-dark-primary focus:ring-opacity-20 outline-none transition-all placeholder-gray-400 ${className || ''}`}
                {...props}
            />
        </div>
    );
};

export const Select: React.FC<React.SelectHTMLAttributes<HTMLSelectElement> & { label?: string }> = ({
    label,
    id,
    children,
    className,
    ...props
}) => {
    const { currentThemeColors } = usePreferences();
    return (
        <div className="w-full">
            {label && (
                <label
                    htmlFor={id}
                    className={`block text-xs font-bold uppercase tracking-wider text-[${currentThemeColors.textSecondary}] mb-1.5`}
                >
                    {label}
                </label>
            )}
            <select
                id={id}
                className={`w-full p-2.5 border border-[${currentThemeColors.border}] rounded-lg bg-[${currentThemeColors.cardBg}] dark:bg-dark-card-bg text-[${currentThemeColors.text}] font-medium focus:border-[${currentThemeColors.primary}] focus:ring-2 focus:ring-[${currentThemeColors.primary}] focus:ring-opacity-20 outline-none transition-all appearance-none pr-8 bg-no-repeat ${className || ''}`}
                style={{
                    backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='${encodeURIComponent(currentThemeColors.textSecondary)}'%3E%3Cpath fill-rule='evenodd' d='M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z' clip-rule='evenodd' /%3E%3C/svg%3E")`,
                    backgroundPosition: 'right 0.75rem center',
                    backgroundSize: '1.2em 1.2em'
                }}
                {...props}
            >
                {children}
            </select>
        </div>
    );
};

export const Textarea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: string }> = ({
    label,
    id,
    className,
    ...props
}) => {
    const { currentThemeColors } = usePreferences();
    return (
        <div className="w-full">
            {label && (
                <label
                    htmlFor={id}
                    className={`block text-xs font-bold uppercase tracking-wider text-[${currentThemeColors.textSecondary}] mb-1.5`}
                >
                    {label}
                </label>
            )}
            <textarea
                id={id}
                className={`w-full p-2.5 border border-[${currentThemeColors.border}] rounded-lg bg-[${currentThemeColors.cardBg}] dark:bg-dark-card-bg text-[${currentThemeColors.text}] font-medium focus:border-[${currentThemeColors.primary}] focus:ring-2 focus:ring-[${currentThemeColors.primary}] focus:ring-opacity-20 outline-none transition-all placeholder-gray-400 ${className || ''}`}
                {...props}
            />
        </div>
    );
};
