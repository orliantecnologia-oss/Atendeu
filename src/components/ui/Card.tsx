import React, { ReactNode } from 'react';
import { usePreferences } from '../../hooks/usePreferences';
import { Icon } from './Icon';

export const Card: React.FC<{
    children: ReactNode;
    className?: string;
    title?: string;
    action?: ReactNode;
    noPadding?: boolean;
    hoverable?: boolean;
    icon?: string;
}> = ({ children, className, title, action, noPadding, hoverable, icon }) => {
    const { currentThemeColors } = usePreferences();
    return (
        <div
            className={`rounded-2xl p-6 shadow-sm border transition-shadow bg-card-bg dark:bg-dark-card-bg border-border-color dark:border-dark-border-color ${hoverable ? 'hover:shadow-md' : ''} ${className}`}
        >
            {title && (
                <div
                    className={`flex items-center justify-between mb-4 border-b border-border-color dark:border-dark-border-color pb-2`}
                >
                    <div className="flex items-center gap-2">
                        {icon && <Icon name={icon} className="text-primary dark:text-dark-primary text-xl" />}
                        <h3 className={`text-lg font-bold text-text-color dark:text-dark-text-color`}>{title}</h3>
                    </div>
                    {action}
                </div>
            )}
            {children}
        </div>
    );
};
