import {
    FinancialData,
    Preferences,
    Expense,
    Income,
    Bill,
    Goal,
    RecurringTransactionRule,
    DashboardWidgetId
} from '../types';
import { TelemetryService } from './telemetry';
import { generateId } from '../utils/formatters';
import { ALL_DASHBOARD_WIDGETS } from '../utils/constants';

const FINANCE_DATA_KEY = 'financeData';
const USER_PREFERENCES_KEY = 'userPreferences';
const GEMINI_API_KEY_STORAGE = 'gemini_api_key_custom'; // Key for localStorage

// --- API KEY MANAGEMENT ---
export const getStoredApiKey = (): string | null => {
    return localStorage.getItem(GEMINI_API_KEY_STORAGE);
};

export const setStoredApiKey = (key: string) => {
    localStorage.setItem(GEMINI_API_KEY_STORAGE, key);
    // Note: Caller must trigger re-init if needed, or we can use an event.
    // In the monolith, this called initializeAI directly. Now AI service should likely listen or be called.
    // For now, we will leave re-init responsibility to the UI or main service integrator.
};

export const removeStoredApiKey = () => {
    localStorage.removeItem(GEMINI_API_KEY_STORAGE);
};

export const loadFinancialData = (): FinancialData => {
    const storedData = localStorage.getItem(FINANCE_DATA_KEY);
    const defaultData: FinancialData = {
        expenses: [],
        incomes: [],
        bills: [],
        goals: [],
        archivedGoals: [],
        recurringRules: []
    };
    if (!storedData || storedData === 'undefined') {
        if (storedData === 'undefined') {
            localStorage.removeItem(FINANCE_DATA_KEY);
        }
        return defaultData;
    }
    try {
        const parsedData = JSON.parse(storedData);
        return {
            expenses: (Array.isArray(parsedData.expenses)
                ? parsedData.expenses.map((e: any) => ({ ...e, id: e.id || generateId() }))
                : []) as Expense[],
            incomes: (Array.isArray(parsedData.incomes)
                ? parsedData.incomes.map((i: any) => ({ ...i, id: i.id || generateId() }))
                : []) as Income[],
            bills: (Array.isArray(parsedData.bills)
                ? parsedData.bills.map((b: any) => ({ ...b, id: b.id || generateId() }))
                : []) as Bill[],
            goals: (Array.isArray(parsedData.goals)
                ? parsedData.goals.map((g: any) => ({
                    ...g,
                    id: g.id || generateId(),
                    allocatedAmount: g.allocatedAmount || 0,
                    goalDueDate: g.goalDueDate || null,
                    category: g.category || null,
                    priority: g.priority || 'Media'
                }))
                : []) as Goal[],
            archivedGoals: (Array.isArray(parsedData.archivedGoals)
                ? parsedData.archivedGoals.map((g: any) => ({
                    ...g,
                    id: g.id || generateId(),
                    allocatedAmount: g.allocatedAmount || 0,
                    goalDueDate: g.goalDueDate || null,
                    category: g.category || null,
                    priority: g.priority || 'Media'
                }))
                : []) as Goal[],
            recurringRules: (Array.isArray(parsedData.recurringRules)
                ? parsedData.recurringRules.map((r: any) => ({
                    ...r,
                    id: r.id || generateId(),
                    type: 'recurringRule',
                    // Migration logic for old data that might have used 'expense'/'income' as type
                    transactionType:
                        r.transactionType || (r.type === 'expense' || r.type === 'income' ? r.type : 'expense')
                }))
                : []) as RecurringTransactionRule[]
        };
    } catch (e) {
        TelemetryService.log('error', 'Error loading financial data from LocalStorage', e);
        localStorage.removeItem(FINANCE_DATA_KEY);
        return defaultData;
    }
};

export const saveFinancialData = (data: FinancialData): void => {
    try {
        localStorage.setItem(FINANCE_DATA_KEY, JSON.stringify(data));
    } catch (e) {
        TelemetryService.log('error', 'Error saving financial data to LocalStorage', e);
        alert('Erro ao salvar os dados. O armazenamento local pode estar cheio.');
    }
};

export const loadPreferences = (): Preferences => {
    const storedPreferences = localStorage.getItem(USER_PREFERENCES_KEY);
    const defaultWidgetOrder = ALL_DASHBOARD_WIDGETS.sort((a, b) => a.defaultOrder - b.defaultOrder).map((w) => w.id);
    const defaultVisibleWidgetIds = defaultWidgetOrder;
    const defaultPreferences: Preferences = {
        theme: 'light',
        fontFamily: 'Roboto',
        fontSize: '16px',
        visibleWidgetIds: defaultVisibleWidgetIds,
        widgetOrder: defaultWidgetOrder,
        privacyMode: false,
        activeModule: 'default'
    };
    if (!storedPreferences || storedPreferences === 'undefined') {
        if (storedPreferences === 'undefined') {
            localStorage.removeItem(USER_PREFERENCES_KEY);
        }
        return defaultPreferences;
    }
    try {
        const parsed = JSON.parse(storedPreferences);
        const visibleWidgetIds =
            Array.isArray(parsed.visibleWidgetIds) &&
                parsed.visibleWidgetIds.every((id: DashboardWidgetId) => ALL_DASHBOARD_WIDGETS.some((w) => w.id === id))
                ? parsed.visibleWidgetIds
                : defaultVisibleWidgetIds;
        const widgetOrder = Array.isArray(parsed.widgetOrder)
            ? parsed.widgetOrder.filter((id: DashboardWidgetId) => visibleWidgetIds.includes(id))
            : [];
        const orderedVisibleWidgets = [...widgetOrder];
        visibleWidgetIds.forEach((id: DashboardWidgetId) => {
            if (!orderedVisibleWidgets.includes(id)) orderedVisibleWidgets.push(id);
        });
        return {
            ...defaultPreferences,
            ...parsed,
            visibleWidgetIds,
            widgetOrder: orderedVisibleWidgets.length > 0 ? orderedVisibleWidgets : defaultWidgetOrder
        };
    } catch (e) {
        TelemetryService.log('error', 'Error loading preferences from LocalStorage', e);
        localStorage.removeItem(USER_PREFERENCES_KEY);
        return defaultPreferences;
    }
};

export const savePreferences = (preferences: Preferences): void => {
    localStorage.setItem(USER_PREFERENCES_KEY, JSON.stringify(preferences));
};
