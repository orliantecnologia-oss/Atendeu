import React, { ReactNode } from 'react';
import { usePreferences } from '../../hooks/usePreferences';
import { Icon } from './Icon';

export const Modal: React.FC<{
    isOpen: boolean;
    onClose: () => void;
    title: string;
    children: ReactNode;
    size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
    footer?: ReactNode;
}> = ({ isOpen, onClose, title, children, size = 'md', footer }) => {
    const { currentThemeColors } = usePreferences();
    if (!isOpen) return null;
    const sizeClasses = { sm: 'max-w-sm', md: 'max-w-md', lg: 'max-w-lg', xl: 'max-w-xl', '2xl': 'max-w-2xl' };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fade-in">
            <div
                className={`bg-card-bg dark:bg-dark-card-bg rounded-2xl shadow-2xl w-[95%] sm:w-full ${sizeClasses[size]} flex flex-col max-h-[90vh] animate-slide-up mx-auto border border-border-color dark:border-dark-border-color`}
            >
                <div className="p-4 sm:p-5 border-b border-border-color dark:border-dark-border-color flex justify-between items-center">
                    <h2 className="text-lg sm:text-xl font-bold text-text-color dark:text-dark-text-color truncate pr-4">
                        {title}
                    </h2>
                    <button
                        onClick={onClose}
                        className="p-1 text-text-secondary dark:text-dark-text-secondary hover:text-primary dark:hover:text-dark-primary transition-colors"
                    >
                        <Icon name="close" />
                    </button>
                </div>
                <div className="p-4 sm:p-6 overflow-y-auto custom-scrollbar">{children}</div>
                {footer && (
                    <div
                        className={`p-4 sm:p-5 border-t border-[${currentThemeColors.border}] bg-[${currentThemeColors.secondary}] rounded-b-2xl`}
                    >
                        {footer}
                    </div>
                )}
            </div>
        </div>
    );
};
