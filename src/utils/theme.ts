import { ChartColorConfig } from '../types';

export const getChartColors = (isDarkMode: boolean): ChartColorConfig => {
    return {
        income: isDarkMode ? '#00DAA0' : '#25A186',
        expense: isDarkMode ? '#FF6F61' : '#EF4444',
        goal: isDarkMode ? '#60A5FA' : '#3B82F6',
        goalLight: isDarkMode ? '#93C5FD' : '#60A5FA',
        cardBg: isDarkMode ? '#1E1E1E' : '#FFFFFF',
        borderColor: isDarkMode ? '#33333330' : '#EAEAEA30',
        textColorSecondary: isDarkMode ? '#A3A3A3' : '#666666',
        pieColors: isDarkMode
            ? ['#A050F0', '#00DAA0', '#FFCA28', '#FF6F61', '#60A5FA', '#B570FF']
            : ['#820AD1', '#25A186', '#F59E0B', '#EF4444', '#3B82F6', '#9A4AE8']
    };
};
