import React, { useState, useEffect } from 'react';
import { Icon } from './Icon';

export const TrialCountdown: React.FC = () => {
    const [timeLeft, setTimeLeft] = useState<string | null>(null);
    const [isLow, setIsLow] = useState(false);

    useEffect(() => {
        const calculateTime = () => {
            const trialText = localStorage.getItem('@multbot_trial_ends');
            const isAdmin = localStorage.getItem('@multbot_admin_logged');

            if (isAdmin || !trialText) {
                setTimeLeft(null);
                return;
            }

            const endsAt = parseInt(trialText, 10);
            const now = Date.now();
            const diff = endsAt - now;

            if (diff <= 0) {
                setTimeLeft('Expirado');
                setIsLow(true);
                return;
            }

            const hrs = Math.floor(diff / (1000 * 60 * 60));
            const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));

            if (hrs < 12) setIsLow(true);

            setTimeLeft(`${hrs}h ${mins}m`);
        };

        calculateTime();
        const timer = setInterval(calculateTime, 60000); // Atualiza a cada minuto
        return () => clearInterval(timer);
    }, []);

    if (!timeLeft) return null;

    return (
        <div className={`flex items-center gap-2 px-3 py-1.5 rounded-full border text-[10px] font-black uppercase tracking-wider transition-all animate-pulse ${isLow
                ? 'bg-red-500/10 border-red-500/30 text-red-500'
                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-500'
            }`}>
            <Icon name="timer" size={14} />
            <span>Teste Grátis: {timeLeft}</span>
        </div>
    );
};
