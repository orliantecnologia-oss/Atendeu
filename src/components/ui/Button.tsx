// src/components/ui/Icon.tsx
import React from 'react';

export const Icon: React.FC<{ name: string; type?: 'outlined'; className?: string; style?: React.CSSProperties }> = ({
    name,
    type,
    className,
    style
}) => (
    <span
        className={`${type === 'outlined' ? 'material-icons-outlined' : 'material-icons'} ${className || ''}`}
        style={style}
    >
        {name}
    </span>
);

// src/components/ui/Button.tsx
import { usePreferences } from '../../hooks/usePreferences';

export const Button: React.FC<
    React.ButtonHTMLAttributes<HTMLButtonElement> & {
        variant?: 'primary' | 'secondary' | 'danger' | 'warning' | 'income' | 'goal' | 'ghost';
        icon?: string;
        isProcessing?: boolean;
    }
> = ({ children, variant = 'primary', icon, className, isProcessing, ...props }) => {
    const { currentThemeColors } = usePreferences();
    const baseClasses =
        'px-4 py-2 rounded-lg font-medium inline-flex items-center justify-center gap-2 transition-all duration-200 focus:outline-none focus:ring-2 focus:ring-offset-1 disabled:opacity-60 min-w-0 shadow-sm';
    let variantClasses = '';

    switch (variant) {
        case 'secondary':
            variantClasses = `bg-secondary dark:bg-dark-secondary hover:bg-gray-200 dark:hover:bg-gray-700 text-text-color dark:text-dark-text-color border border-border-color dark:border-dark-border-color`;
            break;
        case 'danger':
            variantClasses = `bg-expense dark:bg-dark-expense hover:opacity-90 text-white shadow-md`;
            break;
        case 'warning':
            variantClasses = `bg-warning dark:bg-dark-warning hover:opacity-90 text-white shadow-md`;
            break;
        case 'income':
            variantClasses = `bg-income dark:bg-dark-income hover:opacity-90 text-white shadow-md`;
            break;
        case 'goal':
            variantClasses = `bg-goal-color dark:bg-dark-goal-color hover:opacity-90 text-white shadow-md`;
            break;
        case 'ghost':
            variantClasses = `bg-transparent hover:bg-black/5 dark:hover:bg-white/5 text-text-color dark:text-dark-text-color shadow-none`;
            break;
        case 'primary':
        default:
            variantClasses = `bg-primary dark:bg-dark-primary hover:bg-primary-light dark:hover:bg-dark-primary-light text-white shadow-md`;
            break;
    }
    return (
        <button
            className={`${baseClasses} ${variantClasses} ${className || ''}`}
            disabled={isProcessing || props.disabled}
            {...props}
        >
            {isProcessing ? (
                <Icon name="progress_activity" className="animate-spin text-lg" />
            ) : (
                icon && <Icon name={icon} className="text-lg" />
            )}
            {children}
        </button>
    );
};
