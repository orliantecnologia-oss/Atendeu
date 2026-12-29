import React, { useState, useEffect } from 'react';
import { Icon } from './ui/Icon';
import { authFetch, getApiUrl } from '../services/api';
import { formatPrice, usePlanPrices, type PlanId } from '../hooks/usePlanPrices';
import { useSocket } from '../hooks/useSocket';

const CARD_BRANDS: [string, RegExp][] = [
    ['elo', /^(4011(78|79)|431274|438935|451416|457393|45763[12]|504175|50(67|90)|627780|636297|636368|65(0[03-9]|1[67]|50))/],
    ['hipercard', /^(606282|3841)/],
    ['amex', /^3[47]/],
    ['visa', /^4/],
    ['mastercard', /^(5[1-5]|2[2-7])/]
];
const detectBrand = (number: string) => CARD_BRANDS.find(([, pattern]) => pattern.test(number))?.[0];

const BASE_PLANS: { id: PlanId; name: string; period: string; days: number; discount?: string; popular?: boolean; features: string[]; icon: string }[] = [
    {
        id: 'monthly',
        name: 'Starter',
        period: '/mês',
        days: 30,
        features: ['Todas as Funções Liberadas', 'IA OpenRouter (GPT-4o/Claude)', 'CRM Kanban & Disparador', 'Suporte via Chat'],
        icon: 'rocket'
    },
    {
        id: 'semiannual',
        name: 'Professional',
        period: '/semestre',
        days: 180,
        popular: true,
        features: ['Todas as Funções Liberadas', 'IA OpenRouter (GPT-4o/Claude)', 'CRM Kanban & Disparador', 'Suporte Prioritário'],
        icon: 'stars'
    },
    {
        id: 'annual',
        name: 'Enterprise',
        period: '/ano',
        days: 365,
        discount: 'Melhor Valor',
        features: ['Todas as Funções Liberadas', 'IA OpenRouter (Melhores Modelos)', 'Consultoria VIP Estratégica', 'Suporte Direto 24/7'],
        icon: 'business'
    }
];

interface SubscriptionPaywallProps {
    onLogout: () => void;
}

export const SubscriptionPaywall: React.FC<SubscriptionPaywallProps> = ({ onLogout }) => {
    const prices = usePlanPrices();
    const saving = Math.round((1 - prices.semiannual / (prices.monthly * 6)) * 100);
    const plans = BASE_PLANS.map((plan) => ({
        ...plan,
        price: formatPrice(prices[plan.id]),
        perMonth: formatPrice(Math.round((prices[plan.id] / plan.days) * 30)),
        discount: plan.id === 'semiannual' && saving > 0 ? `Economize ${saving}%` : plan.discount
    }));
    const [loadingPlan, setLoadingPlan] = useState<string | null>(null);
    const [pixData, setPixData] = useState<{ qrcode: string, qrcodeBase64: string, link?: string } | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [config, setConfig] = useState<{ card_active: boolean, account_id: string | null } | null>(null);
    const [step, setStep] = useState<'plans' | 'pix' | 'card'>('plans');
    const [selectedPlan, setSelectedPlan] = useState<any>(null);

    // Estados do Cartão
    const [cardData, setCardData] = useState({
        number: '',
        name: '',
        expiry: '',
        cvv: '',
        cpf: '',
        birth: '',
        phone: ''
    });

    useEffect(() => {
        fetchConfig();
    }, []);

    const fetchConfig = async () => {
        try {
            const res = await authFetch(getApiUrl('/api/payment/config'));
            if (res.ok) {
                const data = await res.json();
                setConfig(data);
            }
        } catch (err) {
            console.error('Erro ao buscar config de pagamento:', err);
        }
    };

    useSocket({
        events: {
            payment_success: () => {
                // Sem remover o plano escolhido, a tela de pagamento voltaria mesmo depois de pago.
                localStorage.removeItem('@multbot_selected_plan');
                window.location.reload();
            }
        }
    });

    const handleSelectPlan = (plan: any) => {
        setSelectedPlan(plan);
        if (config?.card_active) {
            // Se tiver cartão ativo, deixa escolher o método
            setStep('plans'); // Na vdd continua no step plans mas abre o modal/seção de escolha
        } else {
            // Se não, vai direto pro PIX
            handleGeneratePix(plan.id);
        }
    };

    const handleGeneratePix = async (planId: string) => {
        setLoadingPlan(planId);
        setError(null);
        try {
            const res = await authFetch(getApiUrl('/api/payment/checkout/pix'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ plan_id: planId })
            });

            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Erro ao gerar PIX');

            setPixData({
                qrcode: data.qrcode,
                qrcodeBase64: data.qrcodeBase64,
                link: data.link
            });
            setStep('pix');
        } catch (err: any) {
            setError(err.message);
        } finally {
            setLoadingPlan(null);
        }
    };

    const handleCardPayment = async (planId: string) => {
        if (!config?.account_id) {
            setError('Configuração de cartão incompleta (Account ID ausente).');
            return;
        }

        const number = cardData.number.replace(/\D/g, '');
        const brand = detectBrand(number);
        if (!brand) {
            setError('Bandeira do cartão não reconhecida. Confira o número ou pague com PIX.');
            return;
        }

        setLoadingPlan(planId);
        setError(null);

        try {
            // 1. Injetar script da Efí se não existir
            if (!(window as any).$gn) {
                await new Promise((resolve, reject) => {
                    const script = document.createElement('script');
                    script.src = 'https://checkout.efipay.com.br/v1/checkout.js';
                    script.onload = resolve;
                    script.onerror = reject;
                    document.body.appendChild(script);
                });
            }

            // 2. Gerar Token (Tokenização)
            const gn = (window as any).$gn;
            gn.ready((checkout: any) => {
                const [month, year] = cardData.expiry.split('/');
                checkout.getPaymentToken({
                    brand,
                    number,
                    cvv: cardData.cvv,
                    expiration_month: month,
                    expiration_year: '20' + year
                }, async (err: any, response: any) => {
                    if (err) {
                        setError('Erro na validação do cartão: ' + (err.error_description || 'Verifique os dados.'));
                        setLoadingPlan(null);
                    } else {
                        try {
                            const payment_token = response.data.payment_token;

                            // 3. Enviar para o Backend
                                        const res = await authFetch(getApiUrl('/api/payment/checkout/card'), {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({
                                    plan_id: planId,
                                    payment_token,
                                    customer: {
                                        name: cardData.name,
                                        email: (JSON.parse(localStorage.getItem('@multbot_user') || '{}')).email,
                                        cpf: cardData.cpf,
                                        birth: cardData.birth,
                                        phone: cardData.phone
                                    }
                                })
                            });

                            const data = await res.json();
                            if (!res.ok) throw new Error(data.error || 'Erro no processamento do cartão');

                            // O backend já dispara o socket de sucesso, então o useSocket cuidará do reload
                        } catch (e: any) {
                            setError(e.message);
                            setLoadingPlan(null);
                        }
                    }
                });
            });

        } catch (err: any) {
            setError(err.message);
            setLoadingPlan(null);
        }
    };

    const copyPix = () => {
        if (pixData?.qrcode) {
            navigator.clipboard.writeText(pixData.qrcode);
        }
    };

    return (
        <div className="absolute inset-0 z-[50] glass-morphism flex items-center justify-center overflow-y-auto p-4 animate-fade-in relative">
            {/* Background Effects */}
            <div className="absolute inset-0 overflow-hidden pointer-events-none">
                <div className="absolute top-0 right-0 w-[800px] h-[800px] bg-emerald-500/10 rounded-full blur-[120px]" />
                <div className="absolute bottom-0 left-0 w-[600px] h-[600px] bg-blue-500/10 rounded-full blur-[100px]" />
            </div>

            <div className="relative w-full max-w-6xl my-auto">
                <div className="text-center mb-6 animate-fade-in-up">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-[9px] font-bold uppercase tracking-[0.2em] mb-4">
                        <Icon name="verified_user" size={12} /> Sistema de Pagamento Seguro
                    </div>
                    <h1 className="text-3xl sm:text-5xl font-black text-white mb-2 tracking-tight leading-none">
                        Escolha seu Plano <span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 to-emerald-600">Enterprise</span>
                    </h1>
                    <p className="text-slate-400 text-sm max-w-xl mx-auto">
                        Ativação instantânea via PIX. Escolha o período ideal e receba acesso na hora.
                    </p>

                    {error && (
                        <div className="mt-4 bg-red-500/10 border border-red-500/20 text-red-400 p-3 rounded-xl max-w-md mx-auto flex items-center gap-3 animate-shake">
                            <Icon name="error_outline" size={18} />
                            <span className="font-bold text-xs">{error}</span>
                        </div>
                    )}
                </div>

                {step === 'plans' && (
                    <div className="grid md:grid-cols-3 gap-4 mb-6 items-stretch">
                        {plans.map((plan) => {
                            const isLoading = loadingPlan === plan.id;
                            const isPopular = plan.popular;

                            return (
                                <div
                                    key={plan.id}
                                    className={`
                                        group relative flex flex-col rounded-[2rem] p-6 transition-all duration-500
                                        ${isPopular
                                            ? 'bg-slate-800/80 border-2 border-emerald-500/50 shadow-[0_0_40px_-10px_rgba(16,185,129,0.2)]'
                                            : 'bg-slate-900/40 border border-white/5'
                                        }
                                        hover:border-emerald-500/30 hover:bg-slate-800/60
                                    `}
                                >
                                    {isPopular && (
                                        <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 bg-gradient-to-r from-emerald-500 to-green-600 text-white text-[9px] font-black uppercase tracking-widest py-1.5 px-5 rounded-full shadow-xl shadow-emerald-500/20 z-20">
                                            Recomendado
                                        </div>
                                    )}

                                    <div className="flex items-center gap-3 mb-4">
                                        <div className={`
                                            w-11 h-11 rounded-xl flex items-center justify-center transition-transform group-hover:scale-105
                                            ${isPopular ? 'bg-emerald-500 text-white' : 'bg-white/5 text-slate-400'}
                                        `}>
                                            <Icon name={plan.icon} size={22} />
                                        </div>
                                        <div>
                                            <h3 className="text-lg font-bold text-white leading-tight">{plan.name}</h3>
                                            {plan.discount && (
                                                <span className="text-[8px] font-black text-emerald-400 uppercase tracking-wider">
                                                    {plan.discount}
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    <div className="mb-4 border-b border-white/5 pb-4">
                                        <div className="flex items-baseline gap-1">
                                            <span className="text-3xl font-black text-white">{plan.price}</span>
                                            <span className="text-slate-500 text-xs font-medium">{plan.period}</span>
                                        </div>
                                        <p className="text-[10px] text-slate-500 mt-1">Equivale a {plan.perMonth}/mês</p>
                                    </div>

                                    <div className="flex-1 space-y-2.5 mb-6">
                                        {plan.features.map((feature, i) => (
                                            <div key={i} className="flex items-center gap-2.5">
                                                <div className="shrink-0 w-4 h-4 rounded-full flex items-center justify-center bg-emerald-500/10 text-emerald-400">
                                                    <Icon name="check" size={10} />
                                                </div>
                                                <span className="text-xs text-slate-300 font-medium leading-tight">{feature}</span>
                                            </div>
                                        ))}
                                    </div>

                                    <button
                                        onClick={() => handleSelectPlan(plan)}
                                        disabled={loadingPlan !== null}
                                        className={`
                                            mt-auto w-full py-3.5 rounded-[1.2rem] font-black text-[11px] uppercase tracking-widest transition-all active:scale-95
                                            ${isLoading
                                                ? 'bg-emerald-500/20 text-emerald-400'
                                                : isPopular
                                                    ? 'bg-emerald-600 text-white hover:bg-emerald-500 shadow-lg shadow-emerald-500/20'
                                                    : 'bg-white/10 text-white hover:bg-emerald-600'
                                            }
                                        `}
                                    >
                                        {isLoading ? (
                                            <div className="flex items-center justify-center gap-2">
                                                <div className="w-3.5 h-3.5 border-2 border-emerald-400/30 border-t-emerald-400 rounded-full animate-spin" />
                                                <span>Aguarde...</span>
                                            </div>
                                        ) : (
                                            <div className="flex items-center justify-center gap-2">
                                                <span>Ativar AGORA</span>
                                                <Icon name="chevron_right" size={14} />
                                            </div>
                                        )}
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                )}

                {/* MODAL DE ESCOLHA DE MÉTODO */}
                {selectedPlan && step === 'plans' && (
                    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-fade-in">
                        <div className="bg-slate-900 border border-white/10 rounded-[2.5rem] p-8 max-w-lg w-full shadow-2xl relative">
                            <button onClick={() => setSelectedPlan(null)} className="absolute top-6 right-6 text-slate-500 hover:text-white transition-colors">
                                <Icon name="close" />
                            </button>
                            <h3 className="text-2xl font-black text-white mb-2 uppercase tracking-tight italic">Checkout Seguro</h3>
                            <p className="text-slate-400 text-xs mb-8 uppercase tracking-widest font-bold">Plano {selectedPlan.name} • {formatPrice(prices[selectedPlan.id as PlanId])}</p>

                            <div className="grid gap-4">
                                <button
                                    onClick={() => handleGeneratePix(selectedPlan.id)}
                                    className="group flex items-center gap-4 p-6 bg-slate-800 hover:bg-emerald-600/10 border border-white/5 hover:border-emerald-500/30 rounded-3xl transition-all"
                                >
                                    <div className="w-12 h-12 rounded-xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center group-hover:bg-emerald-500 group-hover:text-white">
                                        <Icon name="pix" size={24} />
                                    </div>
                                    <div className="text-left">
                                        <p className="text-sm font-black text-white uppercase">Pagar via PIX</p>
                                        <p className="text-[10px] text-slate-500">Aprovação imediata e sem taxas extras.</p>
                                    </div>
                                </button>

                                {config?.card_active && (
                                    <button
                                        onClick={() => setStep('card')}
                                        className="group flex items-center gap-4 p-6 bg-slate-800 hover:bg-blue-600/10 border border-white/5 hover:border-blue-500/30 rounded-3xl transition-all"
                                    >
                                        <div className="w-12 h-12 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center group-hover:bg-blue-500 group-hover:text-white">
                                            <Icon name="credit_card" size={24} />
                                        </div>
                                        <div className="text-left">
                                            <p className="text-sm font-black text-white uppercase">Cartão de Crédito</p>
                                            <p className="text-[10px] text-slate-500">Parcele sua assinatura ou pague à vista.</p>
                                        </div>
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                )}

                {step === 'pix' && pixData && (
                    <div className="max-w-md mx-auto animate-fade-in-up">
                        <div className="bg-slate-900/60 backdrop-blur-3xl border border-emerald-500/30 rounded-[2.5rem] p-8 text-center shadow-2xl relative overflow-hidden">
                            <div className="absolute top-0 left-1/2 -translate-x-1/2 w-40 h-1 bg-emerald-500 shadow-[0_0_30px_rgba(16,185,129,0.8)]" />

                            <div className="mb-6">
                                <div className="w-16 h-16 rounded-2xl bg-emerald-500/10 text-emerald-400 flex items-center justify-center mx-auto mb-4 border border-emerald-500/20 shadow-lg shadow-emerald-500/5">
                                    <Icon name="pix" size={32} />
                                </div>
                                <h2 className="text-xl font-black text-white mb-1 uppercase tracking-tight">Pagamento PIX</h2>
                                <p className="text-slate-400 text-xs">Escaneie o código para ativação instantânea.</p>
                            </div>

                            {pixData.qrcodeBase64 ? (
                                <div className="bg-white p-4 rounded-[1.5rem] mx-auto w-48 h-48 mb-6 flex items-center justify-center shadow-2xl ring-4 ring-emerald-500/10">
                                    <img src={pixData.qrcodeBase64} alt="QR Code Pix" className="w-full h-full object-contain" />
                                </div>
                            ) : (
                                <div className="bg-amber-500/5 border border-amber-500/10 p-4 rounded-xl mb-6 text-amber-500 text-[10px] flex flex-col items-center gap-2">
                                    <Icon name="report_problem" size={24} />
                                    <p>QR Code indisponível. Use o código Copia e Cola.</p>
                                </div>
                            )}

                            <div className="grid gap-2.5">
                                <button
                                    onClick={copyPix}
                                    className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-black text-xs flex items-center justify-center gap-3 transition-all active:scale-95"
                                >
                                    <Icon name="content_copy" size={16} /> COPIAR CÓDIGO PIX
                                </button>

                                <button
                                    onClick={() => setStep('plans')}
                                    className="mt-2 text-[10px] font-bold text-slate-500 hover:text-white transition-colors flex items-center justify-center gap-1.5"
                                >
                                    <Icon name="arrow_back" size={12} /> Outro Método de Pagamento
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                {step === 'card' && selectedPlan && (
                    <div className="max-w-md mx-auto animate-fade-in-up">
                        <div className="bg-slate-900/60 backdrop-blur-3xl border border-blue-500/30 rounded-[2.5rem] p-8 shadow-2xl relative">
                            <h2 className="text-xl font-black text-white mb-6 uppercase tracking-tight italic flex items-center gap-2">
                                <Icon name="credit_card" className="text-blue-500" /> Dados do Cartão
                            </h2>

                            <div className="space-y-4">
                                <div className="space-y-1">
                                    <label className="text-[9px] font-black text-slate-500 uppercase ml-1">Número do Cartão</label>
                                    <input
                                        type="text"
                                        placeholder="0000 0000 0000 0000"
                                        value={cardData.number}
                                        onChange={e => setCardData({ ...cardData, number: e.target.value })}
                                        className="w-full bg-slate-950/50 border border-white/10 rounded-xl p-3.5 text-sm text-white focus:border-blue-500 focus:outline-none transition-all"
                                    />
                                </div>

                                <div className="space-y-1">
                                    <label className="text-[9px] font-black text-slate-500 uppercase ml-1">Nome no Cartão</label>
                                    <input
                                        type="text"
                                        placeholder="COMO ESTÁ ESCRITO NO CARTÃO"
                                        value={cardData.name}
                                        onChange={e => setCardData({ ...cardData, name: e.target.value })}
                                        className="w-full bg-slate-950/50 border border-white/10 rounded-xl p-3.5 text-sm text-white focus:border-blue-500 focus:outline-none transition-all uppercase"
                                    />
                                </div>

                                <div className="grid grid-cols-2 gap-4">
                                    <div className="space-y-1">
                                        <label className="text-[9px] font-black text-slate-500 uppercase ml-1">Validade</label>
                                        <input
                                            type="text"
                                            placeholder="MM/AA"
                                            value={cardData.expiry}
                                            onChange={e => setCardData({ ...cardData, expiry: e.target.value })}
                                            className="w-full bg-slate-950/50 border border-white/10 rounded-xl p-3.5 text-sm text-white focus:border-blue-500 focus:outline-none transition-all"
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <label className="text-[9px] font-black text-slate-500 uppercase ml-1">CVV</label>
                                        <input
                                            type="text"
                                            placeholder="123"
                                            value={cardData.cvv}
                                            onChange={e => setCardData({ ...cardData, cvv: e.target.value })}
                                            className="w-full bg-slate-950/50 border border-white/10 rounded-xl p-3.5 text-sm text-white focus:border-blue-500 focus:outline-none transition-all"
                                        />
                                    </div>
                                </div>

                                <div className="h-px bg-white/5 my-2" />

                                <div className="space-y-1">
                                    <label className="text-[9px] font-black text-slate-500 uppercase ml-1">CPF do Titular</label>
                                    <input
                                        type="text"
                                        placeholder="000.000.000-00"
                                        value={cardData.cpf}
                                        onChange={e => setCardData({ ...cardData, cpf: e.target.value })}
                                        className="w-full bg-slate-950/50 border border-white/10 rounded-xl p-3.5 text-sm text-white focus:border-blue-500 focus:outline-none transition-all"
                                    />
                                </div>

                                <div className="grid grid-cols-2 gap-4">
                                    <div className="space-y-1">
                                        <label className="text-[9px] font-black text-slate-500 uppercase ml-1">Nascimento</label>
                                        <input
                                            type="text"
                                            placeholder="AAAA-MM-DD"
                                            value={cardData.birth}
                                            onChange={e => setCardData({ ...cardData, birth: e.target.value })}
                                            className="w-full bg-slate-950/50 border border-white/10 rounded-xl p-3.5 text-sm text-white focus:border-blue-500 focus:outline-none transition-all"
                                        />
                                    </div>
                                    <div className="space-y-1">
                                        <label className="text-[9px] font-black text-slate-500 uppercase ml-1">Celular</label>
                                        <input
                                            type="text"
                                            placeholder="(00) 00000-0000"
                                            value={cardData.phone}
                                            onChange={e => setCardData({ ...cardData, phone: e.target.value })}
                                            className="w-full bg-slate-950/50 border border-white/10 rounded-xl p-3.5 text-sm text-white focus:border-blue-500 focus:outline-none transition-all"
                                        />
                                    </div>
                                </div>

                                <button
                                    onClick={() => handleCardPayment(selectedPlan.id)}
                                    disabled={loadingPlan !== null}
                                    className="w-full py-4 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-black text-xs uppercase tracking-widest transition-all shadow-lg shadow-blue-600/20 flex items-center justify-center gap-2"
                                >
                                    {loadingPlan ? (
                                        <>
                                            <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                            <span>Processando...</span>
                                        </>
                                    ) : (
                                        <>
                                            <Icon name="verified" size={16} /> FINALIZAR PAGAMENTO
                                        </>
                                    )}
                                </button>

                                <button
                                    onClick={() => setStep('plans')}
                                    className="w-full text-[10px] font-bold text-slate-500 hover:text-white transition-colors"
                                >
                                    Cancelar e Voltar
                                </button>
                            </div>
                        </div>
                    </div>
                )}

                <div className="mt-4 flex flex-col sm:flex-row items-center justify-center gap-6 text-slate-500 opacity-50">
                    <div className="flex items-center gap-2">
                        <Icon name="verified" className="text-emerald-500" size={14} />
                        <span className="text-[9px] font-black uppercase tracking-widest">Acesso Instantâneo</span>
                    </div>
                    <div className="flex items-center gap-2">
                        <Icon name="security" className="text-blue-500" size={14} />
                        <span className="text-[9px] font-black uppercase tracking-widest">Pagamento Protegido</span>
                    </div>
                    <button
                        onClick={onLogout}
                        className="flex items-center gap-2 hover:text-white transition-colors"
                    >
                        <Icon name="logout" size={14} />
                        <span className="text-[9px] font-black uppercase tracking-widest">Sair</span>
                    </button>
                </div>
            </div>
        </div>
    );
};
