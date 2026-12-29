import React from 'react';
import { THEME_COLORS } from '../utils/constants';
import type { ActivityModule } from '../utils/modules';

export interface Expense {
    id: string;
    type: 'expense';
    value: number;
    date: string; // YYYY-MM-DD
    category: string;
    desc?: string;
}

export interface Income {
    id: string;
    type: 'income';
    value: number;
    date: string; // YYYY-MM-DD
    source: string;
    desc?: string;
}

export interface Bill {
    id: string;
    type: 'bill';
    value: number;
    dueDate: string; // YYYY-MM-DD
    desc: string;
    paid: boolean;
}

export type GoalPriority = 'Alta' | 'Media' | 'Baixa';

export interface Goal {
    id: string;
    type: 'goal';
    name: string;
    targetAmount: number;
    allocatedAmount: number;
    creationDate: string; // YYYY-MM-DD
    goalDueDate?: string | null; // YYYY-MM-DD
    category?: string | null;
    priority: GoalPriority;
}

// --- Recurring Transactions Types ---
export type RecurringFrequency = 'diaria' | 'semanal' | 'quinzenal' | 'mensal' | 'anual';

export interface RecurringTransactionRule {
    id: string;
    type: 'recurringRule';
    transactionType: 'expense' | 'income';
    description: string;
    value: number;
    categoryOrSource: string;
    frequency: RecurringFrequency;
    startDate: string;
    nextDueDate: string;
    dayOfMonth?: number;
    dayOfWeek?: number;
    endDate?: string | null;
    totalOccurrences?: number | null;
    occurrencesLeft?: number | null;
    isActive: boolean;
    notes?: string;
}

export interface FinancialData {
    expenses: Expense[];
    incomes: Income[];
    bills: Bill[];
    goals: Goal[];
    archivedGoals: Goal[];
    recurringRules: RecurringTransactionRule[];
}

export type DashboardWidgetId =
    | 'balance'
    | 'dailySummary'
    | 'billsDue'
    | 'expensesByCategory'
    | 'incomesBySource'
    | 'billsByDescription'
    | 'goalsProgress';

export interface DashboardWidget {
    id: DashboardWidgetId;
    name: string;
    description?: string;
    defaultOrder: number;
    defaultSpan: string;
}

export interface Preferences {
    theme: 'light' | 'dark';
    fontFamily: 'Roboto' | 'Poppins' | 'Bebas Neue' | 'Inter';
    fontSize: '14px' | '16px' | '18px';
    visibleWidgetIds: DashboardWidgetId[];
    widgetOrder: DashboardWidgetId[];
    privacyMode: boolean;
    activeModule: ActivityModule;
    notifications?: boolean;
    soundEnabled?: boolean;
    language?: string;
    autoResponseDelay?: number;
}

export type FinancialItem = Expense | Income | Bill | Goal | RecurringTransactionRule;
export type FinancialItemType = 'expense' | 'income' | 'bill' | 'goal' | 'recurringRule';

export type TabKey =
    | 'dashboard'
    | 'admin-master'
    | 'expenses'
    | 'incomes'
    | 'bills'
    | 'goals'
    | 'budgeting'
    | 'recurring'
    | 'pix-tool'
    | 'receipt-generator'
    | 'pix-carne'
    | 'ai-insights'
    | 'financial-health';

export interface ChartColorConfig {
    income: string;
    expense: string;
    goal: string;
    goalLight: string;
    cardBg: string;
    borderColor: string;
    textColorSecondary: string;
    pieColors: string[];
}

export interface PieChartDataEntry {
    name: string;
    value: number;
    [key: string]: any;
}

export type ChatSender = 'user' | 'bot' | 'system';

export interface ChatMessage {
    id: string;
    text: string;
    sender: ChatSender;
    timestamp: Date;
    metadata?: any;
}

export interface BudgetCategorySuggestion {
    categoryName: string;
    suggestedAmount: number;
    notes?: string;
}

export interface AISuggestedBudget {
    suggestedCategories: BudgetCategorySuggestion[];
    summaryNotes?: string;
}

// --- Observability & Telemetry Types (DevOps Maturity Level 2) ---
export type LogLevel = 'info' | 'warn' | 'error' | 'debug';

export interface TelemetryEvent {
    eventName: string;
    properties?: Record<string, any>;
    timestamp: string;
}

export interface ErrorLog {
    message: string;
    stack?: string;
    context?: string;
    severity: LogLevel;
    timestamp: string;
}

export interface PreferencesContextType {
    preferences: Preferences;
    setPreferences: React.Dispatch<React.SetStateAction<Preferences>>;
    chartColors: ChartColorConfig;
    currentThemeColors: typeof THEME_COLORS.light;
    togglePrivacyMode: () => void;
}
