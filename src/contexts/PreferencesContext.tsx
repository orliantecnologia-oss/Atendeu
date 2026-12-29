import React, { createContext, useState, useEffect } from 'react';
import { PreferencesContextType, Preferences } from '../types';
import { loadPreferences, savePreferences } from '../services/storage';
import { THEME_COLORS } from '../utils/constants';
import { getChartColors } from '../utils/theme';

export const PreferencesContext = createContext<PreferencesContextType | undefined>(undefined);

export const PreferencesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    // Lê o que foi salvo antes da primeira gravação, senão os padrões sobrescreveriam a escolha do usuário.
    const [preferences, setPreferences] = useState<Preferences>(() => loadPreferences() || {
        theme: 'light',
        fontSize: '16px',
        fontFamily: 'Inter',
        privacyMode: false,
        visibleWidgetIds: [],
        widgetOrder: [],
        notifications: true,
        soundEnabled: true,
        language: 'pt-BR',
        autoResponseDelay: 2000,
        activeModule: 'default'
    });

    useEffect(() => {
        savePreferences(preferences);
        document.documentElement.classList.toggle('dark', preferences.theme === 'dark');
        document.documentElement.style.fontFamily = `'${preferences.fontFamily}', sans-serif`;
        const isMobile = window.matchMedia('(max-width: 767px)').matches;
        document.documentElement.style.fontSize = isMobile ? '14px' : preferences.fontSize;
    }, [preferences]);

    const togglePrivacyMode = () => {
        setPreferences((prev) => ({ ...prev, privacyMode: !prev.privacyMode }));
    };

    const chartColors = getChartColors(preferences.theme === 'dark');
    // @ts-ignore
    const currentThemeColors = preferences.theme === 'dark' ? THEME_COLORS.dark : THEME_COLORS.light;

    return (
        <PreferencesContext.Provider
            value={{
                preferences,
                setPreferences,
                chartColors,
                currentThemeColors,
                togglePrivacyMode
            }}
        >
            {children}
        </PreferencesContext.Provider>
    );
};

export const usePreferences = () => {
    const context = React.useContext(PreferencesContext);
    if (context === undefined) {
        throw new Error('usePreferences must be used within a PreferencesProvider');
    }
    return context;
};
