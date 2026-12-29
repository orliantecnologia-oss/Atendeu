import { FinancialData, Expense, Income, Bill, RecurringTransactionRule } from '../types';
import { TelemetryService } from '../services/telemetry';
import { generateId, getTodayDateString } from './formatters';

export interface FilteredPeriodData {
    filteredExpenses: Expense[];
    filteredIncomes: Income[];
    filteredPaidBills: Bill[];
    billsDueInPeriod: Bill[];
}

export const calculateBalance = (allData: FinancialData): number => {
    const totalIncomes = allData.incomes.reduce((sum, income) => sum + (income.value || 0), 0);
    const totalExpenseItems = allData.expenses.reduce((sum, expense) => sum + (expense.value || 0), 0);
    const totalPaidBills = allData.bills.filter((b) => b.paid).reduce((sum, bill) => sum + (bill.value || 0), 0);
    const totalAllocatedToGoals = allData.goals.reduce((sum, goal) => sum + (goal.allocatedAmount || 0), 0);
    return totalIncomes - totalExpenseItems - totalPaidBills - totalAllocatedToGoals;
};

export const filterDataByPeriod = (
    allData: FinancialData,
    periodType: 'all' | 'today' | 'week' | 'month' | 'year' | 'specific-date' | 'custom',
    customStartDateStr?: string | null,
    customEndDateStr?: string | null
): FilteredPeriodData => {
    const now = new Date();
    let startDate = new Date(0);
    let endDate = new Date(8640000000000000);

    switch (periodType) {
        case 'today':
            startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
            endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
            break;
        case 'week':
            endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
            startDate = new Date(now);
            startDate.setDate(startDate.getDate() - 6);
            startDate.setHours(0, 0, 0, 0);
            break;
        case 'month':
            endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
            startDate = new Date(now);
            startDate.setDate(startDate.getDate() - 29);
            startDate.setHours(0, 0, 0, 0);
            break;
        case 'year':
            endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
            startDate = new Date(now);
            startDate.setFullYear(startDate.getFullYear() - 1);
            startDate.setDate(startDate.getDate() + 1);
            startDate.setHours(0, 0, 0, 0);
            break;
        case 'custom':
            if (customStartDateStr && customEndDateStr) {
                try {
                    // Parse as UTC to avoid timezone shifts
                    const [sYear, sMonth, sDay] = customStartDateStr.split('-').map(Number);
                    const [eYear, eMonth, eDay] = customEndDateStr.split('-').map(Number);
                    startDate = new Date(Date.UTC(sYear, sMonth - 1, sDay, 0, 0, 0, 0));
                    endDate = new Date(Date.UTC(eYear, eMonth - 1, eDay, 23, 59, 59, 999));
                } catch {
                    startDate = new Date(0);
                    endDate = new Date(8640000000000000);
                }
            }
            break;
        // kept for backward compatibility if any, though likely not used in updated App.tsx
        case 'specific-date':
            if (customEndDateStr) {
                try {
                    const [year, month, day] = customEndDateStr.split('-').map(Number);
                    endDate = new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999));
                    startDate = new Date(0);
                } catch {
                    /* ignore */
                }
            }
            break;
        case 'all':
        default:
            break;
    }

    const isWithinDateRange = (dateString: string | undefined): boolean => {
        if (!dateString) return false;
        try {
            const [year, month, day] = dateString.split('-').map(Number);
            const itemDate = new Date(Date.UTC(year, month - 1, day));
            if (isNaN(itemDate.getTime())) return false;
            return itemDate >= startDate && itemDate <= endDate;
        } catch {
            return false;
        }
    };

    const filteredExpenses = allData.expenses.filter((expense) => isWithinDateRange(expense.date));
    const filteredIncomes = allData.incomes.filter((income) => isWithinDateRange(income.date));
    const billsDueInPeriod = allData.bills.filter((bill) => isWithinDateRange(bill.dueDate));
    const filteredPaidBills = billsDueInPeriod.filter((bill) => bill.paid);

    return { filteredExpenses, filteredIncomes, filteredPaidBills, billsDueInPeriod };
};

export const aggregateByCategory = (
    items: (Expense | Bill | Income)[]
): { name: string; value: number; [key: string]: any }[] => {
    const aggregated: { [key: string]: number } = {};
    items.forEach((item) => {
        let key = 'N/A';
        if ('category' in item && item.category) key = item.category;
        else if ('source' in item && item.source) key = item.source;
        else if ('desc' in item && item.desc) key = item.desc;
        aggregated[key] = (aggregated[key] || 0) + (item.value || 0);
    });
    return Object.entries(aggregated).map(([name, value]) => ({ name, value }));
};

export function calculateNextDueDate(
    rule: Pick<RecurringTransactionRule, 'frequency' | 'startDate' | 'dayOfMonth' | 'dayOfWeek'>,
    currentNextDueDateStr: string
): string {
    const currentDueDate = new Date(currentNextDueDateStr + 'T00:00:00Z');
    let nextDate = new Date(currentDueDate);
    switch (rule.frequency) {
        case 'diaria':
            nextDate.setUTCDate(currentDueDate.getUTCDate() + 1);
            break;
        case 'semanal':
            nextDate.setUTCDate(currentDueDate.getUTCDate() + 7);
            break;
        case 'quinzenal':
            nextDate.setUTCDate(currentDueDate.getUTCDate() + 14);
            break;
        case 'mensal':
            const targetDay =
                rule.dayOfMonth !== undefined ? rule.dayOfMonth : new Date(rule.startDate + 'T00:00:00Z').getUTCDate();
            let nextMonth = currentDueDate.getUTCMonth() + 1;
            let nextYear = currentDueDate.getUTCFullYear();
            if (nextMonth > 11) {
                nextMonth = 0;
                nextYear++;
            }
            nextDate = new Date(Date.UTC(nextYear, nextMonth, 1));
            const daysInNextMonth = new Date(nextYear, nextMonth + 1, 0).getUTCDate();
            nextDate.setUTCDate(Math.min(targetDay, daysInNextMonth));
            break;
        case 'anual':
            const originalRuleMonth = rule.startDate
                ? new Date(rule.startDate + 'T00:00:00Z').getUTCMonth()
                : currentDueDate.getUTCMonth();
            const originalRuleDay = rule.startDate
                ? new Date(rule.startDate + 'T00:00:00Z').getUTCDate()
                : currentDueDate.getUTCDate();
            nextDate = new Date(Date.UTC(currentDueDate.getUTCFullYear() + 1, originalRuleMonth, originalRuleDay));
            break;
    }
    return nextDate.toISOString().split('T')[0];
}

export function processRecurringTransactions(currentData: FinancialData): {
    updatedData: FinancialData;
    newItemsGenerated: Array<Expense | Income>;
} {
    const todayStr = getTodayDateString();
    const today = new Date(todayStr + 'T00:00:00Z');
    const newItemsGenerated: Array<Expense | Income> = [];
    let rulesUpdated = false;

    const updatedRecurringRules = currentData.recurringRules.map((rule) => {
        if (!rule.isActive) return rule;
        const mutableRule = { ...rule };
        let ruleNextDueDate = new Date(mutableRule.nextDueDate + 'T00:00:00Z');

        while (mutableRule.isActive && ruleNextDueDate <= today) {
            rulesUpdated = true;
            let newItem: Expense | Income;
            if (mutableRule.transactionType === 'expense') {
                newItem = {
                    id: generateId(),
                    type: 'expense',
                    value: mutableRule.value,
                    date: mutableRule.nextDueDate,
                    desc: `${mutableRule.description} (Recorrente)`,
                    category: mutableRule.categoryOrSource
                };
            } else {
                newItem = {
                    id: generateId(),
                    type: 'income',
                    value: mutableRule.value,
                    date: mutableRule.nextDueDate,
                    desc: `${mutableRule.description} (Recorrente)`,
                    source: mutableRule.categoryOrSource
                };
            }
            newItemsGenerated.push(newItem);

            if (mutableRule.totalOccurrences !== undefined && mutableRule.totalOccurrences !== null) {
                mutableRule.occurrencesLeft = (mutableRule.occurrencesLeft ?? mutableRule.totalOccurrences) - 1;
                if (mutableRule.occurrencesLeft <= 0) mutableRule.isActive = false;
            }
            const nextCalculatedDueDateStr = calculateNextDueDate(mutableRule, mutableRule.nextDueDate);
            mutableRule.nextDueDate = nextCalculatedDueDateStr;
            ruleNextDueDate = new Date(nextCalculatedDueDateStr + 'T00:00:00Z');

            if (mutableRule.isActive && mutableRule.endDate) {
                const endDateObj = new Date(mutableRule.endDate + 'T23:59:59Z');
                if (ruleNextDueDate > endDateObj) mutableRule.isActive = false;
            }
            if (new Date(mutableRule.nextDueDate + 'T00:00:00Z') <= new Date(newItem.date + 'T00:00:00Z')) {
                TelemetryService.log(
                    'error',
                    'Breaking infinite loop in recurring processing for rule',
                    mutableRule.id
                );
                mutableRule.isActive = false;
            }
        }
        return mutableRule;
    });

    if (newItemsGenerated.length > 0 || rulesUpdated) {
        TelemetryService.log('info', `Generated ${newItemsGenerated.length} recurring transactions`);
        return {
            updatedData: {
                ...currentData,
                expenses: [
                    ...currentData.expenses,
                    ...(newItemsGenerated.filter((item) => item.type === 'expense') as Expense[])
                ],
                incomes: [
                    ...currentData.incomes,
                    ...(newItemsGenerated.filter((item) => item.type === 'income') as Income[])
                ],
                recurringRules: updatedRecurringRules
            },
            newItemsGenerated
        };
    }
    return { updatedData: currentData, newItemsGenerated: [] };
}
