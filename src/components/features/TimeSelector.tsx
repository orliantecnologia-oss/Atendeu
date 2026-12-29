import React from 'react';
import { Icon } from '../ui/Icon';

interface TimeSelectorProps {
    value: number;
    unit: string;
    onChangeValue: (v: number) => void;
    onChangeUnit: (u: 'hours' | 'minutes') => void;
    label: string;
}

export const TimeSelector: React.FC<TimeSelectorProps> = ({
    value,
    unit,
    onChangeValue,
    onChangeUnit,
    label
}) => (
    <div className="flex flex-col">
        <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5">{label}</label>
        <div className="flex items-center bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg p-1 w-full max-w-[160px] shadow-sm hover:border-emerald-400/50 transition-colors group-focus-within:border-emerald-500">
            <button
                onClick={() => onChangeValue(Math.max(1, value - 1))}
                className="w-8 h-8 flex items-center justify-center text-gray-400 hover:text-emerald-600 hover:bg-white dark:hover:bg-gray-700 rounded-md transition-all active:scale-95"
            >
                <Icon name="remove" size={14} />
            </button>
            <div className="flex-1 text-center flex flex-col items-center justify-center leading-none px-1">
                <span className="text-sm font-bold text-gray-800 dark:text-white">{value}</span>
                <button
                    onClick={() => onChangeUnit(unit === 'hours' ? 'minutes' : 'hours')}
                    className="text-[9px] text-gray-400 font-bold uppercase hover:text-emerald-500 transition-colors w-full text-center mt-0.5 cursor-pointer underline decoration-dotted decoration-gray-300 hover:decoration-emerald-500"
                    title="Clique para alternar unidade"
                >
                    {unit === 'hours' ? 'HORAS' : 'MINUTOS'}
                </button>
            </div>
            <button
                onClick={() => onChangeValue(value + 1)}
                className="w-8 h-8 flex items-center justify-center text-gray-400 hover:text-emerald-600 hover:bg-white dark:hover:bg-gray-700 rounded-md transition-all active:scale-95"
            >
                <Icon name="add" size={14} />
            </button>
        </div>
    </div>
);
