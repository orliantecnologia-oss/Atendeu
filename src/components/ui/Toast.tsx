import React, { useEffect } from 'react';
import { Icon } from './Icon';
import { usePreferences } from '../../contexts/PreferencesContext';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface ToastProps {
    id: string;
    message: string;
    type: ToastType;
    duration?: number;
    onClose: (id: string) => void;
}

export const Toast: React.FC<ToastProps> = ({ id, message, type, duration = 3000, onClose }) => {
    const { currentThemeColors } = usePreferences();

    useEffect(() => {
        const timer = setTimeout(() => {
            onClose(id);
        }, duration);
        return () => clearTimeout(timer);
    }, [id, duration, onClose]);

    let bgClass = '';
    let iconName = '';
    let iconColor = '';

    switch (type) {
        case 'success':
            bgClass = 'bg-white dark:bg-gray-800 border-l-4 border-green-500';
            iconName = 'check_circle';
            iconColor = 'text-green-500';
            break;
        case 'error':
            bgClass = 'bg-white dark:bg-gray-800 border-l-4 border-red-500';
            iconName = 'error';
            iconColor = 'text-red-500';
            break;
        case 'warning':
            bgClass = 'bg-white dark:bg-gray-800 border-l-4 border-amber-500';
            iconName = 'warning';
            iconColor = 'text-amber-500';
            break;
        case 'info':
        default:
            bgClass = 'bg-white dark:bg-gray-800 border-l-4 border-blue-500';
            iconName = 'info';
            iconColor = 'text-blue-500';
            break;
    }

    return (
        <div
            className={`fixed top-4 right-4 z-[9999] flex items-center p-4 rounded-xl shadow-2xl border transition-all duration-300 transform translate-y-0 opacity-100 ${
                type === 'success'
                    ? 'bg-green-100 dark:bg-green-900/30 border-green-500 text-green-800 dark:text-green-200'
                    : type === 'error'
                      ? 'bg-red-100 dark:bg-red-900/30 border-red-500 text-red-800 dark:text-red-200'
                      : type === 'warning'
                        ? 'bg-yellow-100 dark:bg-yellow-900/30 border-yellow-500 text-yellow-800 dark:text-yellow-200'
                        : 'bg-card-bg dark:bg-dark-card-bg border-primary text-text-color dark:text-dark-text-color'
            }`}
        >
            <Icon
                name={
                    type === 'success'
                        ? 'check_circle'
                        : type === 'error'
                          ? 'error'
                          : type === 'warning'
                            ? 'warning'
                            : 'info'
                }
                className="mr-3 text-2xl"
            />
            <span className="font-medium pr-8">{message}</span>
            <button
                onClick={() => onClose(id)}
                className="absolute top-2 right-2 p-1 rounded-full hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
            >
                <Icon name="close" className="text-sm" />
            </button>
        </div>
    );
};
