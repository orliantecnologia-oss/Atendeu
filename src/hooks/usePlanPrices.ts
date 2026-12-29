import { useEffect, useState } from 'react';
import { getApiUrl } from '../services/api';

export type PlanId = 'monthly' | 'semiannual' | 'annual';
const DEFAULTS: Record<PlanId, number> = { monthly: 97, semiannual: 297, annual: 497 };

export const formatPrice = (value: number) =>
    `R$ ${value.toLocaleString('pt-BR', { minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 })}`;

/** Preços definidos pelo administrador: a tela precisa mostrar o mesmo valor que será cobrado. */
export const usePlanPrices = (): Record<PlanId, number> => {
    const [prices, setPrices] = useState(DEFAULTS);
    useEffect(() => {
        fetch(getApiUrl('/api/payment/config'))
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                if (!data?.prices) return;
                setPrices({
                    monthly: Number(data.prices.monthly) || DEFAULTS.monthly,
                    semiannual: Number(data.prices.semiannual) || DEFAULTS.semiannual,
                    annual: Number(data.prices.annual) || DEFAULTS.annual
                });
            })
            .catch(() => {});
    }, []);
    return prices;
};
