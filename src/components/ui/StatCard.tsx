import React from 'react';
import { usePreferences } from '../../hooks/usePreferences';
import { Icon } from './Icon';
import { PrivacyMask } from './PrivacyMask';

export const StatCard: React.FC<{
    title: string;
    value: string;
    icon: string;
    color: string;
    trend?: string;
    trendUp?: boolean;
}> = ({ title, value, icon, color, trend, trendUp }) => {
    const { currentThemeColors } = usePreferences(); // This line is no longer strictly needed for the main card styling but might be used elsewhere or for the icon background.
    return (
        <div className="bg-card-bg dark:bg-dark-card-bg p-3 sm:p-4 rounded-xl shadow-sm border border-border-color dark:border-dark-border-color flex items-center justify-between hover:shadow-md transition-shadow">
            <div className="flex-1 min-w-0 pr-2">
                <p className="text-xs text-text-secondary dark:text-dark-text-secondary font-bold uppercase tracking-wider mb-1 truncate">
                    {title}
                </p>
                <h3 className="text-lg sm:text-xl font-extrabold text-text-color dark:text-dark-text-color truncate">
                    <PrivacyMask>{value}</PrivacyMask>
                </h3>
                {trend && (
                    <p
                        className={`text-[10px] sm:text-xs mt-0.5 font-bold ${trendUp ? 'text-green-600' : 'text-red-600'} flex items-center truncate`}
                    >
                        <Icon name="trending_up" className="text-xs mr-0.5" /> {trend}
                    </p>
                )}
            </div>
            <div
                className={`w-10 h-10 sm:w-12 sm:h-12 rounded-full flex-shrink-0 flex items-center justify-center bg-opacity-10`}
                style={{ backgroundColor: `${color}20` }}
            >
                <Icon name={icon} className="text-xl sm:text-2xl" style={{ color: color }} />
            </div>
        </div>
    );
};
