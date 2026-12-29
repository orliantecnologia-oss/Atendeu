import React from 'react';
import { PieChart, Pie, Cell, Tooltip as RechartsTooltip, Legend, ResponsiveContainer } from 'recharts';
import { usePreferences } from '../../hooks/usePreferences';
import { formatCurrency, formatDateToBrazilian } from '../../utils/formatters';
import { PieChartDataEntry } from '../../types';

const CustomTooltipContent: React.FC<any> = ({ active, payload, label, formatter, title }) => {
    const { currentThemeColors } = usePreferences();
    if (active && payload && payload.length) {
        return (
            <div
                className={`p-3 bg-card-bg dark:bg-dark-card-bg border border-border-color dark:border-dark-border-color rounded-lg shadow-xl text-sm z-50`}
            >
                {title && <p className={`font-bold text-text-color dark:text-dark-text-color mb-1`}>{title}</p>}
                {label && (
                    <p className={`text-text-secondary dark:text-dark-text-secondary`}>
                        {typeof label === 'string' ? label : formatDateToBrazilian(String(label))}
                    </p>
                )}
                {payload.map((pld: any, index: number) => (
                    <p
                        key={index}
                        style={{ color: pld.fill || pld.stroke || currentThemeColors.text }}
                        className="font-bold"
                    >
                        {`${
                            pld.name ||
                            pld.dataKey
                                ?.toString()
                                .replace(/([A-Z])/g, ' $1')
                                .replace(/^./, (str: string) => str.toUpperCase())
                        }: ${formatter ? formatter(pld.value) : pld.value}`}
                    </p>
                ))}
            </div>
        );
    }
    return null;
};

export const SimplePieChart: React.FC<{ data: PieChartDataEntry[]; title?: string; colors: string[] }> = ({
    data,
    colors
}) => {
    return (
        <div className="h-48 w-full">
            <ResponsiveContainer>
                <PieChart>
                    <Pie
                        data={data.length > 0 ? data : [{ name: 'Sem dados', value: 1 }]}
                        cx="50%"
                        cy="50%"
                        innerRadius={45}
                        outerRadius={65}
                        paddingAngle={5}
                        dataKey="value"
                    >
                        {data.length > 0 ? (
                            data.map((_, i) => (
                                <Cell key={`cell-${i}`} fill={colors[i % colors.length]} strokeWidth={0} />
                            ))
                        ) : (
                            <Cell fill="#E5E7EB" />
                        )}
                    </Pie>
                    <RechartsTooltip content={<CustomTooltipContent formatter={formatCurrency} />} />
                    <Legend
                        verticalAlign="bottom"
                        height={24}
                        iconType="circle"
                        wrapperStyle={{ fontSize: '11px', fontWeight: 600 }}
                    />
                </PieChart>
            </ResponsiveContainer>
        </div>
    );
};

export { CustomTooltipContent }; // Exporting as it might be used by other charts
