import React, { useState, useEffect, useRef } from 'react';
import { formatPrice, usePlanPrices } from '../hooks/usePlanPrices';
import { Icon } from './ui/Icon';

interface LandingPageProps {
    onLogin: () => void;
    onRegister: () => void;
}

const AnimatedCounter: React.FC<{ end: number, suffix?: string, duration?: number }> = ({ end, suffix = '', duration = 2000 }) => {
    const [count, setCount] = useState(0);
    const ref = useRef<HTMLDivElement>(null);
    const started = useRef(false);

    useEffect(() => {
        const observer = new IntersectionObserver(([entry]) => {
            if (entry.isIntersecting && !started.current) {
                started.current = true;
                const start = Date.now();
                const timer = setInterval(() => {
                    const progress = Math.min((Date.now() - start) / duration, 1);
                    setCount(Math.floor(progress * end));
                    if (progress >= 1) clearInterval(timer);
                }, 16);
            }
        }, { threshold: 0.3 });
        if (ref.current) observer.observe(ref.current);
        return () => observer.disconnect();
    }, [end, duration]);

    return <div ref={ref}>{count.toLocaleString('pt-BR')}{suffix}</div>;
};

// --- Componentes Locais ---

const FaqItem: React.FC<{ question: string, answer: string }> = ({ question, answer }) => {
    const [isOpen, setIsOpen] = useState(false);

    return (
        <div
            onClick={() => setIsOpen(!isOpen)}
            className={`border border-white/5 rounded-2xl cursor-pointer transition-all duration-300 ${isOpen ? 'bg-slate-800/80' : 'bg-slate-900/50 hover:bg-slate-800/50'}`}
        >
            <div className="p-6 flex items-center justify-between gap-4">
                <h3 className="font-bold text-lg text-white">{question}</h3>
                <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-transform duration-300 ${isOpen ? 'bg-emerald-500/20 text-emerald-400 rotate-180' : 'bg-slate-800 text-slate-400'}`}>
                    <Icon name="expand_more" size={20} />
                </div>
            </div>
            <div
                className={`overflow-hidden transition-all duration-300 ${isOpen ? 'max-h-96 opacity-100' : 'max-h-0 opacity-0'}`}
            >
                <div className="px-6 pb-6 text-slate-300 leading-relaxed text-sm">
                    {answer}
                </div>
            </div>
        </div>
    );
};

const PhoneMockupAnimation: React.FC<{ onRegister: () => void }> = ({ onRegister }) => {
    const [step, setStep] = useState(0);

    /* 
      Fluxo da Animação do Chat:
      0: Inicial (vazio)
      1: Cliente envia MSG 1
      2: Bot Digitando...
      3: Bot responde MSG 1
      4: Cliente responde MSG 2
      5: Bot Digitando...
      6: Bot responde MSG 2 com Catálogo/Botão
    */
    useEffect(() => {
        let timeout: NodeJS.Timeout;

        switch (step) {
            case 0: timeout = setTimeout(() => setStep(1), 1000); break;
            case 1: timeout = setTimeout(() => setStep(2), 800); break;
            case 2: timeout = setTimeout(() => setStep(3), 1500); break;
            case 3: timeout = setTimeout(() => setStep(4), 2500); break;
            case 4: timeout = setTimeout(() => setStep(5), 1000); break;
            case 5: timeout = setTimeout(() => setStep(6), 1800); break;
            case 6: timeout = setTimeout(() => setStep(0), 6000); break; // Looping
        }

        return () => clearTimeout(timeout);
    }, [step]);

    return (
        <div className="relative mx-auto w-full max-w-[320px] aspect-[9/19] bg-slate-900 rounded-[3rem] border-[8px] border-slate-800 shadow-2xl shadow-emerald-500/20 overflow-hidden flex flex-col group">
            {/* Notch */}
            <div className="absolute top-0 inset-x-0 h-6 bg-slate-800 rounded-b-3xl w-40 mx-auto z-20 flex justify-center items-end pb-1.5">
                <div className="w-12 h-1.5 bg-black/50 rounded-full"></div>
            </div>

            {/* App Header (WhatsApp Like) */}
            <div className="bg-[#075e54] pt-10 pb-3 px-4 flex items-center gap-3 shadow-md z-10 shrink-0">
                <div className="w-10 h-10 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-800 shrink-0 border border-white/20">
                    <Icon name="smart_toy" size={24} />
                </div>
                <div className="flex-1 min-w-0">
                    <h4 className="text-white font-bold text-sm truncate">Lara AI - Vendas</h4>
                    <p className="text-emerald-100/80 text-[10px] m-0">
                        {step === 2 || step === 5 ? 'digitando...' : 'online'}
                    </p>
                </div>
            </div>

            {/* Chat Body */}
            <div className="flex-1 bg-[#0b141a] p-4 flex flex-col gap-3 overflow-hidden relative" style={{ backgroundImage: 'url("https://w0.peakpx.com/wallpaper/508/179/HD-wallpaper-whatsapp-dark-android-background-black-dark-theme-grey-pattern-texture.jpg")', backgroundSize: 'cover', backgroundBlendMode: 'overlay', backgroundColor: 'rgba(11, 20, 26, 0.95)' }}>

                {/* Message 1: Client */}
                <div className={`flex justify-end transition-all duration-500 origin-bottom-right ${step >= 1 ? 'scale-100 opacity-100' : 'scale-75 opacity-0 h-0 hidden'}`}>
                    <div className="bg-[#005c4b] text-[#e9edef] p-3 rounded-2xl rounded-tr-sm max-w-[85%] text-sm shadow-sm relative">
                        Olá! Vi o anúncio de vocês no Insta. Gostaria de saber mais sobre os planos de internet.
                        <span className="text-[10px] text-emerald-400 absolute bottom-1 right-2 inline-flex items-center gap-0.5"><Icon name="done_all" size={12} /> 10:45</span>
                    </div>
                </div>

                {/* Typing Indicator */}
                {(step === 2 || step === 5) && (
                    <div className="flex justify-start transition-all duration-300 animate-fade-in-up">
                        <div className="bg-[#202c33] p-3.5 rounded-2xl rounded-tl-sm shadow-sm flex gap-1 items-center">
                            <div className="w-1.5 h-1.5 bg-slate-500 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                            <div className="w-1.5 h-1.5 bg-slate-500 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                            <div className="w-1.5 h-1.5 bg-slate-500 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
                        </div>
                    </div>
                )}

                {/* Message 2: Bot */}
                <div className={`flex justify-start transition-all duration-500 origin-bottom-left ${step >= 3 ? 'scale-100 opacity-100' : 'scale-75 opacity-0 h-0 hidden'}`}>
                    <div className="bg-[#202c33] text-[#e9edef] p-3 pb-5 rounded-2xl rounded-tl-sm max-w-[90%] text-sm shadow-sm relative">
                        Olá! Seja bem-vindo à nossa rede ⚡<br /><br />
                        Nossos planos residenciais começam a partir de <strong>R$ 89,90</strong> por 500 Megas.<br /><br />
                        Posso agendar a visita de um técnico para você?
                        <span className="text-[10px] text-slate-400 absolute bottom-1 right-2">10:45</span>
                    </div>
                </div>

                {/* Message 3: Client */}
                <div className={`flex justify-end transition-all duration-500 origin-bottom-right ${step >= 4 ? 'scale-100 opacity-100' : 'scale-75 opacity-0 h-0 hidden'}`}>
                    <div className="bg-[#005c4b] text-[#e9edef] p-3 pb-5 rounded-2xl rounded-tr-sm max-w-[85%] text-sm shadow-sm relative">
                        Sim, amanhã de manhã seria ótimo.
                        <span className="text-[10px] text-emerald-400 absolute bottom-1 right-2 inline-flex items-center gap-0.5"><Icon name="done_all" size={12} /> 10:46</span>
                    </div>
                </div>

                {/* Message 4: Bot (Final) */}
                <div className={`flex justify-start transition-all duration-500 origin-bottom-left ${step >= 6 ? 'scale-100 opacity-100' : 'scale-75 opacity-0 h-0 hidden'}`}>
                    <div className="bg-[#202c33] text-[#e9edef] p-0 rounded-2xl rounded-tl-sm max-w-[90%] text-sm shadow-lg overflow-hidden relative">
                        <div className="p-3 pb-6">
                            Perfeito! 📅 Visita agendada para <strong>amanhã às 09:00</strong>.<br /><br />
                            A ordem de serviço #4588 foi enviada ao seu e-mail.
                            <span className="text-[10px] text-slate-400 absolute bottom-1 right-2">10:46</span>
                        </div>
                        {/* Interactive List Button Mock */}
                        <div className="border-t border-white/5 p-2 bg-[#2a3942] hover:bg-[#32454f] cursor-pointer text-center text-blue-400 font-medium transition-colors" onClick={onRegister}>
                            Ver Detalhes do Agendamento
                        </div>
                    </div>
                </div>

                {/* Overlay CTA (Shows on hover of the component) */}
                <div className="absolute inset-0 bg-slate-900/80 backdrop-blur-sm opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center p-6 text-center z-30">
                    <Icon name="smart_toy" size={48} className="text-emerald-500 mb-4" />
                    <h4 className="font-bold text-white mb-2">IA Trabalhando 24h</h4>
                    <p className="text-xs text-slate-300 mb-6">Atendimentos perfeitos, sem espera e integrados ao seu calendário e CRM.</p>
                    <button onClick={onRegister} className="px-6 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-white font-bold rounded-full text-sm shadow-lg shadow-emerald-500/30 transition-all hover:scale-105">
                        Testar Grátis
                    </button>
                </div>
            </div>

            {/* Input Bar */}
            <div className="bg-[#202c33] p-2 flex items-center gap-2 shrink-0 z-10 pb-6 rounded-b-[2.5rem]">
                <div className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 shrink-0">
                    <Icon name="add" size={24} />
                </div>
                <div className="flex-1 bg-[#2a3942] rounded-full h-10 px-4 text-slate-400 flex items-center text-sm">
                    Mensagem
                </div>
                <div className="w-10 h-10 bg-emerald-600 rounded-full flex items-center justify-center text-white shrink-0 shadow-md">
                    <Icon name="mic" size={20} />
                </div>
            </div>
        </div>
    );
};


// --- Componente Principal ---

export const LandingPage: React.FC<LandingPageProps> = ({ onLogin, onRegister }) => {
    const prices = usePlanPrices();
    const saving = Math.round((1 - prices.semiannual / (prices.monthly * 6)) * 100);
    const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

    return (
        <div className="min-h-screen bg-[#020617] text-white selection:bg-indigo-500/30 overflow-x-hidden font-sans bg-grid">
            {/* Ticker de Urgência */}
            <div className="fixed top-0 left-0 right-0 z-[60] bg-gradient-to-r from-emerald-700 to-emerald-600 text-white text-xs font-bold py-2 px-4 flex items-center justify-center gap-3 overflow-hidden">
                <span className="relative flex h-2 w-2 shrink-0"><span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75" /><span className="relative inline-flex rounded-full h-2 w-2 bg-white" /></span>
                <div className="whitespace-nowrap animate-marquee-slow">
                    🔥 Mais de 4.200 vendas geradas esta semana &nbsp;&nbsp;•&nbsp;&nbsp; ⚡ 98% de taxa de uptime garantida &nbsp;&nbsp;•&nbsp;&nbsp; 🚀 Setup em menos de 3 minutos &nbsp;&nbsp;•&nbsp;&nbsp; ✅ Sem contrato de fidelidade &nbsp;&nbsp;•&nbsp;&nbsp; 🔐 Dados protegidos pela Lei LGPD
                </div>
            </div>
            {/* Nav */}
            <nav className="fixed top-8 left-0 right-0 z-50 glass-morphism border-b border-white/5 transition-all">
                <div className="max-w-7xl mx-auto px-6 h-20 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-green-600 flex items-center justify-center shadow-lg shadow-emerald-500/20">
                            <Icon name="admin_panel_settings" className="text-white" size={24} />
                        </div>
                        <span className="text-xl font-black tracking-tight">
                            Multi Bot <span className="text-emerald-400">AI</span>
                        </span>
                    </div>
                    <div className="hidden lg:flex items-center gap-8 text-sm font-semibold text-slate-400">
                        <a href="#funcionalidades" className="hover:text-white transition-colors">Funcionalidades</a>
                        <a href="#como-funciona" className="hover:text-white transition-colors">Como Funciona</a>
                        <a href="#depoimentos" className="hover:text-white transition-colors">Depoimentos</a>
                        <a href="#precos" className="hover:text-white transition-colors">Planos</a>
                        <a href="#faq" className="hover:text-white transition-colors">FAQ</a>
                    </div>
                    <div className="flex items-center gap-3">
                        <button onClick={onLogin} className="hidden sm:block text-sm font-bold text-slate-300 hover:text-white transition-colors px-4 py-2">Fazer Login</button>
                        <button
                            onClick={() => { localStorage.removeItem('@multbot_selected_plan'); onRegister(); }}
                            className="text-sm font-bold bg-white text-slate-900 hover:bg-emerald-400 hover:text-white px-4 md:px-6 py-2.5 rounded-full transition-all shadow-lg hover:-translate-y-0.5"
                        >Teste Grátis</button>
                        <button onClick={() => setMobileMenuOpen(!mobileMenuOpen)} className="lg:hidden w-10 h-10 flex items-center justify-center text-slate-400 hover:text-white transition-colors">
                            <Icon name={mobileMenuOpen ? 'close' : 'menu'} size={24} />
                        </button>
                    </div>
                </div>
                {/* Menu Mobile */}
                {mobileMenuOpen && (
                    <div className="lg:hidden bg-slate-950/95 backdrop-blur-xl border-t border-white/5 px-6 py-8 flex flex-col gap-6">
                        {[['#funcionalidades', 'Funcionalidades'], ['#como-funciona', 'Como Funciona'], ['#depoimentos', 'Depoimentos'], ['#precos', 'Planos'], ['#faq', 'FAQ']].map(([href, label]) => (
                            <a key={href} href={href} onClick={() => setMobileMenuOpen(false)} className="text-lg font-bold text-slate-300 hover:text-white transition-colors">{label}</a>
                        ))}
                        <div className="pt-4 border-t border-white/5 flex flex-col gap-3">
                            <button onClick={() => { setMobileMenuOpen(false); onLogin(); }} className="w-full py-3 border border-white/10 rounded-xl text-sm font-bold text-white">Fazer Login</button>
                            <button onClick={() => { setMobileMenuOpen(false); onRegister(); }} className="w-full py-3 bg-emerald-600 rounded-xl text-sm font-bold text-white">Iniciar Teste Grátis</button>
                        </div>
                    </div>
                )}
            </nav>

            {/* Hero Section */}
            <main className="pt-32 pb-20 px-6 relative overflow-hidden">
                <div className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[1200px] h-[600px] bg-emerald-600/10 rounded-full blur-[150px] pointer-events-none" />

                <div className="max-w-5xl mx-auto flex flex-col items-center pt-10 relative z-10 text-center">

                    {/* Hero Text */}
                    <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-slate-800/80 border border-white/5 text-emerald-400 text-xs font-bold mb-6 animate-fade-in-up backdrop-blur-sm shadow-xl hover:border-emerald-500/30 transition-colors cursor-pointer" onClick={onRegister}>
                        <span className="relative flex h-2 w-2">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                        </span>
                        SaaS Multi-Atendimento Oficial • Nova Versão
                    </div>

                    <h1 className="text-5xl lg:text-7xl font-black tracking-tight mb-8 leading-[1.1] animate-fade-in-up md:max-w-4xl" style={{ animationDelay: '100ms' }}>
                        O Melhor Atendente <br className="hidden md:block" />
                        do seu Negócio <br className="hidden md:block" />
                        <span className="text-gradient">
                            Nunca Dorme.
                        </span>
                    </h1>

                    <p className="text-xl text-slate-400 mb-10 leading-relaxed max-w-3xl animate-fade-in-up font-medium" style={{ animationDelay: '200ms' }}>
                        Transforme seu simples número de WhatsApp em um <strong>Ecossistema de Vendas</strong> robusto. Inteligência Artificial humanizada, Agendamentos, Disparo contra Bloqueio e CRM Kanban integrados.
                    </p>

                    <div className="flex flex-col sm:flex-row items-center justify-center gap-4 mb-8 animate-fade-in-up" style={{ animationDelay: '300ms' }}>
                        <button
                            onClick={() => {
                                localStorage.removeItem('@multbot_selected_plan');
                                onRegister();
                            }}
                            className="w-full sm:w-auto px-8 py-4 bg-emerald-600 hover:bg-emerald-500 text-white rounded-full font-black text-lg shadow-[0_0_40px_-10px_rgba(16,185,129,0.5)] transition-all hover:scale-105 hover:shadow-[0_0_60px_-15px_rgba(16,185,129,0.7)] flex items-center justify-center gap-2"
                        >
                            <Icon name="rocket_launch" />
                            Iniciar Automação Grátis
                        </button>
                    </div>

                    {/* Trust Bar */}
                    <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-8 mb-12 animate-fade-in-up" style={{ animationDelay: '350ms' }}>
                        {[{ icon: 'pix', label: 'Pagamento via PIX' }, { icon: 'verified_user', label: 'Dados LGPD Seguros' }, { icon: 'bolt', label: 'Acesso Imediato' }, { icon: 'block', label: 'Sem Cartão de Crédito' }].map((item, i) => (
                            <div key={i} className="flex items-center gap-2 text-xs font-bold text-slate-500">
                                <Icon name={item.icon} size={16} className="text-emerald-500" />
                                {item.label}
                            </div>
                        ))}
                    </div>

                    {/* VSL / YouTube Video Section */}
                    <div className="w-full rounded-[2rem] p-2 glass-card relative z-20 animate-fade-in-up mb-16" style={{ animationDelay: '400ms' }}>
                        <div className="absolute -top-10 -right-10 w-40 h-40 bg-indigo-500/20 rounded-full blur-3xl z-[-1]" />
                        <div className="absolute -bottom-10 -left-10 w-40 h-40 bg-purple-500/20 rounded-full blur-3xl z-[-1]" />

                        <div className="aspect-video w-full rounded-2xl overflow-hidden bg-black/40 relative z-10 shadow-inner border border-white/5">
                            <iframe
                                className="w-full h-full"
                                src="https://www.youtube.com/embed/xqOD7h0dZu4?autoplay=0&rel=0&modestbranding=1"
                                title="Apresentação Multi Bot AI"
                                frameBorder="0"
                                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                                allowFullScreen
                            ></iframe>
                        </div>
                    </div>

                    {/* Users proof */}
                    <div className="flex items-center justify-center gap-4 pt-4 animate-fade-in-up" style={{ animationDelay: '500ms' }}>
                        <div className="flex -space-x-4">
                            <img className="w-10 h-10 rounded-full border-2 border-[#020617]" src="https://i.pravatar.cc/150?img=11" alt="User" />
                            <img className="w-10 h-10 rounded-full border-2 border-[#020617]" src="https://i.pravatar.cc/150?img=12" alt="User" />
                            <img className="w-10 h-10 rounded-full border-2 border-[#020617]" src="https://i.pravatar.cc/150?img=13" alt="User" />
                            <img className="w-10 h-10 rounded-full border-2 border-[#020617]" src="https://i.pravatar.cc/150?img=14" alt="User" />
                            <div className="w-10 h-10 rounded-full border-2 border-[#020617] bg-emerald-600 flex items-center justify-center text-xs font-bold text-white shadow-inner z-10">4k+</div>
                        </div>
                        <div className="text-sm text-slate-400 font-medium text-left">
                            Operações escalando <br /><span className="text-white font-bold">com nossa máquina.</span>
                        </div>
                    </div>
                </div>
            </main>

            {/* Logo Cloud (Prova Social Fake Padrão B2B) */}
            <section className="py-10 border-y border-white/5 bg-slate-900/30">
                <div className="max-w-7xl mx-auto px-6 text-center">
                    <p className="text-sm font-bold text-slate-500 uppercase tracking-widest mb-8">Empresas locais de alta conversão confiam em nossa infraestrutura</p>
                    <div className="flex flex-wrap justify-center items-center gap-8 md:gap-16 opacity-50 grayscale hover:grayscale-0 transition-all duration-500">
                        {/* Placeholder text for logos */}
                        <div className="text-xl font-black font-serif">Barba & Cabelo Co.</div>
                        <div className="text-xl font-black tracking-tighter">TECH IMPORTS</div>
                        <div className="text-xl font-black italic">Dr. Sorriso Odonto</div>
                        <div className="text-xl font-black">NetTurbo Telecom</div>
                        <div className="text-xl font-black tracking-widest">IMOBILIÁRIA PRIME</div>
                    </div>
                </div>
            </section>

            {/* Métricas de Impacto */}
            <section className="py-20 bg-gradient-to-r from-slate-900 to-[#020617] border-b border-white/5">
                <div className="max-w-7xl mx-auto px-6">
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-8">
                        {[{ end: 4200, suffix: '+', label: 'Vendas Geradas', icon: 'trending_up', color: 'text-emerald-400' },
                        { end: 98, suffix: '%', label: 'Uptime Garantido', icon: 'verified', color: 'text-blue-400' },
                        { end: 3, suffix: 'min', label: 'Setup Completo', icon: 'bolt', color: 'text-amber-400' },
                        { end: 24, suffix: 'h', label: 'Atendimento 24/7', icon: 'schedule', color: 'text-rose-400' }
                        ].map((stat, i) => (
                            <div key={i} className="text-center p-6 rounded-[2rem] bg-slate-900/50 border border-white/5 hover:border-white/10 transition-all group">
                                <div className={`text-4xl md:text-5xl font-black mb-2 ${stat.color} group-hover:scale-110 transition-transform`}>
                                    <AnimatedCounter end={stat.end} suffix={stat.suffix} />
                                </div>
                                <div className="flex items-center justify-center gap-1.5 text-slate-500 text-sm font-bold">
                                    <Icon name={stat.icon} size={14} className={stat.color} />
                                    {stat.label}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* Diferenciais / Funcionalidades */}
            <section id="funcionalidades" className="py-32 relative">
                <div className="absolute top-0 left-0 w-full h-[800px] bg-gradient-to-b from-slate-900/50 to-transparent pointer-events-none" />

                <div className="max-w-7xl mx-auto px-6 relative z-10">
                    <div className="text-center mb-20">
                        <h2 className="text-4xl md:text-5xl font-black mb-6">Substitua até 5 ferramentas caríssimas.</h2>
                        <p className="text-slate-400 text-lg md:text-xl max-w-3xl mx-auto font-medium">Você não precisa pagar um Disparador, um CRM e um Software de Agendamento separados. Unificamos a tecnologia de ponta B2B em um só lugar.</p>
                    </div>

                    <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
                        {[
                            { icon: 'smart_toy', color: 'from-indigo-500 to-purple-400', title: 'Integração GPT/DeepSeek', desc: 'Ative um prompt inteligente. A IA negocia, tira dúvidas complexas (lendo arquivos seus) e persuade o cliente sem parecer um robô engessado.' },
                            { icon: 'view_kanban', color: 'from-blue-500 to-cyan-400', title: 'CRM Kanban Integrado', desc: 'Ao iniciar uma conversa, o cliente cai no seu Funil Visual. Mova os cards, crie anotações, e adicione TAGs para saber exatamente quem está quente para comprar.' },
                            { icon: 'schedule_send', color: 'from-amber-500 to-orange-400', title: 'Disparador Anti-Block', desc: 'Nossa engine de disparo imita digitação humana, insere pauses orgânicos e injeta variáveis customizadas. O algoritmo do WhatsApp não detecta robôs.' },
                            { icon: 'storefront', color: 'from-fuchsia-500 to-pink-400', title: 'Catálogo de Produtos', desc: 'Sua IA com acesso direto aos seus produtos. Ela sugere links de compra, analisa preços e consulta estoque automaticamente durante a conversa.' },
                            { icon: 'event_available', color: 'from-cyan-500 to-blue-400', title: 'Assitente de Agendamento', desc: 'Configure as horas e dias da sua clínica ou barbearia. A IA marca horários livres e envia lembretes para evitar no-show dos seus clientes.' },
                            { icon: 'support_agent', color: 'from-rose-500 to-red-400', title: 'Atendimento Híbrido', desc: 'O cliente pediu pra falar com humano? A IA pausa a própria execução e transfere o ticket para sua tela de Live Chat para você fechar a venda a dedo.' }
                        ].map((feat, i) => (
                            <div key={i} className="glass-card p-8 rounded-[2rem] hover:bg-white/5 transition-all group hover:-translate-y-1 hover:shadow-indigo-500/10 hover:border-white/20">
                                <div className={`w-14 h-14 rounded-2xl bg-gradient-to-br ${feat.color} p-0.5 shadow-lg mb-6 group-hover:rotate-6 transition-transform`}>
                                    <div className="w-full h-full bg-[#020617] rounded-2xl flex items-center justify-center">
                                        <Icon name={feat.icon} size={28} className="text-white" />
                                    </div>
                                </div>
                                <h3 className="text-2xl font-bold mb-4">{feat.title}</h3>
                                <p className="text-slate-400 text-[15px] leading-relaxed font-medium">{feat.desc}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* Para Quem É */}
            <section className="py-24 bg-slate-900/30 border-y border-white/5">
                <div className="max-w-7xl mx-auto px-6">
                    <div className="text-center mb-16">
                        <h2 className="text-4xl md:text-5xl font-black mb-4">Para quem é a <span className="text-emerald-400">Multi Bot AI?</span></h2>
                        <p className="text-slate-400 text-lg">Se o seu negócio recebe mensagens, nossa IA vai trabalhar por você.</p>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        {[{ icon: 'content_cut', label: 'Barbearias', color: 'from-amber-500/20 to-amber-600/5 border-amber-500/20 text-amber-400' },
                        { icon: 'local_hospital', label: 'Clínicas', color: 'from-blue-500/20 to-blue-600/5 border-blue-500/20 text-blue-400' },
                        { icon: 'restaurant', label: 'Delivery', color: 'from-rose-500/20 to-rose-600/5 border-rose-500/20 text-rose-400' },
                        { icon: 'wifi', label: 'Provedores', color: 'from-cyan-500/20 to-cyan-600/5 border-cyan-500/20 text-cyan-400' },
                        { icon: 'storefront', label: 'E-commerce', color: 'from-fuchsia-500/20 to-fuchsia-600/5 border-fuchsia-500/20 text-fuchsia-400' },
                        { icon: 'apartment', label: 'Imobiliárias', color: 'from-emerald-500/20 to-emerald-600/5 border-emerald-500/20 text-emerald-400' },
                        { icon: 'school', label: 'Infoprodutores', color: 'from-indigo-500/20 to-indigo-600/5 border-indigo-500/20 text-indigo-400' },
                        { icon: 'all_inclusive', label: 'Sem Limites', color: 'from-slate-500/20 to-slate-600/5 border-slate-500/20 text-slate-300' },
                        ].map((niche, i) => (
                            <div key={i} className={`flex flex-col items-center justify-center gap-3 p-6 rounded-[2rem] bg-gradient-to-b border ${niche.color} hover:-translate-y-1 transition-all cursor-pointer`}>
                                <Icon name={niche.icon} size={36} />
                                <span className="font-black text-sm text-white">{niche.label}</span>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* Demo WhatsApp */}
            <section className="py-24 bg-gradient-to-b from-[#020617] to-slate-900 relative overflow-hidden">
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[1000px] h-[400px] bg-emerald-500/5 rounded-full blur-[120px] pointer-events-none" />

                <div className="max-w-7xl mx-auto px-6 relative z-10">
                    <div className="flex flex-col lg:flex-row items-center gap-16 lg:gap-24">
                        <div className="flex-1 text-center lg:text-left">
                            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs font-bold mb-6">
                                <Icon name="visibility" size={16} /> Experiência do Cliente
                            </div>
                            <h2 className="text-4xl md:text-6xl font-black mb-8 leading-[1.1]">
                                Veja como seu <br />
                                <span className="text-emerald-400">Cliente Interage.</span>
                            </h2>
                            <p className="text-slate-400 text-lg md:text-xl mb-10 leading-relaxed font-medium">
                                Não é apenas um texto automático. Nossa IA simula o comportamento humano: ela <strong>digita</strong>, pensa, responde em segundos e conduz o lead até o agendamento ou a compra final.
                            </p>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 mb-12">
                                <div className="p-4 rounded-2xl bg-slate-800/40 border border-white/5">
                                    <div className="text-emerald-400 mb-2"><Icon name="bolt" /></div>
                                    <h4 className="font-bold text-white mb-1">Resposta Instantânea</h4>
                                    <p className="text-slate-500 text-xs">Vendas perdidas por demora no "oi" nunca mais acontecem.</p>
                                </div>
                                <div className="p-4 rounded-2xl bg-slate-800/40 border border-white/5">
                                    <div className="text-emerald-400 mb-2"><Icon name="groups" /></div>
                                    <h4 className="font-bold text-white mb-1">Várias Conversas</h4>
                                    <p className="text-slate-500 text-xs">A IA atende 1, 10 ou 100 pessoas ao mesmo tempo com perfeição.</p>
                                </div>
                            </div>

                            <button onClick={onRegister} className="px-8 py-4 bg-white text-slate-900 rounded-full font-black text-lg shadow-xl hover:bg-emerald-400 hover:text-white transition-all transform hover:-translate-y-1">
                                Quero essa IA no meu negócio
                            </button>
                        </div>

                        {/* O Mockup Restaurado */}
                        <div className="flex-1 w-full lg:max-w-md animate-fade-in-up">
                            <PhoneMockupAnimation onRegister={onRegister} />
                        </div>
                    </div>
                </div>
            </section>

            {/* Multi-Bot / Agência Section */}
            <section className="py-24 bg-[#020617] relative border-y border-white/5 overflow-hidden">
                <div className="absolute right-0 top-1/2 -translate-y-1/2 w-[800px] h-[800px] bg-indigo-600/5 rounded-full blur-[120px] pointer-events-none" />
                <div className="max-w-7xl mx-auto px-6 relative z-10 flex flex-col md:flex-row items-center gap-16">
                    <div className="flex-1">
                        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-indigo-500/10 border border-indigo-500/20 text-indigo-400 text-xs font-bold mb-6">
                            <Icon name="hub" size={16} /> Arquitetura Multitenant Real
                        </div>
                        <h2 className="text-4xl md:text-5xl font-black mb-6 leading-tight">Por que nosso nome é <br /><span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 to-cyan-400">Multi Bot AI?</span></h2>
                        <p className="text-slate-400 text-lg mb-8 leading-relaxed font-medium">
                            Nós não fomos criados para ser apenas um "robozinho de atendimento". Nosso motor foi desenvolvido para rodar <strong>múltiplas instâncias simultâneas</strong>.
                        </p>
                        <div className="space-y-6">
                            <div className="flex gap-4 items-start">
                                <div className="w-12 h-12 rounded-2xl bg-slate-900 border border-white/10 flex items-center justify-center text-indigo-400 shrink-0 shadow-lg">
                                    <Icon name="devices" size={24} />
                                </div>
                                <div>
                                    <h4 className="text-white font-bold text-lg">Múltiplos Números Conectados</h4>
                                    <p className="text-slate-400 text-sm mt-1">Conecte vários WhatsApps no mesmo painel. Um bot não interfere no outro.</p>
                                </div>
                            </div>
                            <div className="flex gap-4 items-start">
                                <div className="w-12 h-12 rounded-2xl bg-slate-900 border border-white/10 flex items-center justify-center text-emerald-400 shrink-0 shadow-lg">
                                    <Icon name="monetization_on" size={24} />
                                </div>
                                <div>
                                    <h4 className="text-white font-bold text-lg">Trabalhe como Agência (Revenda)</h4>
                                    <p className="text-slate-400 text-sm mt-1">Configure o bot para a empresa do seu cliente, conecte o número dele no seu painel e cobre uma mensalidade passiva por isso.</p>
                                </div>
                            </div>
                        </div>
                    </div>
                    {/* Visual Graphic */}
                    <div className="flex-1 w-full bg-slate-900/50 rounded-[2rem] border border-white/10 p-8 shadow-2xl relative group">
                        <div className="absolute inset-0 bg-gradient-to-tr from-indigo-500/10 to-transparent rounded-[2rem]"></div>
                        <div className="flex flex-col gap-4 relative z-10">
                            {/* Insta 1 */}
                            <div className="bg-[#020617] border border-white/5 p-4 rounded-xl flex items-center justify-between shadow-md origin-left transition-transform group-hover:scale-105">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-full bg-blue-500/20 flex items-center justify-center text-blue-400"><Icon name="local_hospital" /></div>
                                    <div><p className="text-white font-bold text-sm">Clínica Odonto</p><p className="text-emerald-400 text-xs text-left">Conectado (55119999...)</p></div>
                                </div>
                                <Icon name="check_circle" className="text-emerald-500" size={20} />
                            </div>
                            {/* Insta 2 */}
                            <div className="bg-[#020617] border border-white/5 p-4 rounded-xl flex items-center justify-between shadow-md origin-left transition-transform group-hover:scale-105 delay-75">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-full bg-orange-500/20 flex items-center justify-center text-orange-400"><Icon name="restaurant" /></div>
                                    <div><p className="text-white font-bold text-sm">Pizzaria Delivery</p><p className="text-emerald-400 text-xs text-left">Conectado (55219888...)</p></div>
                                </div>
                                <Icon name="check_circle" className="text-emerald-500" size={20} />
                            </div>
                            {/* Insta 3 */}
                            <div className="bg-[#020617] border border-white/5 p-4 rounded-xl flex items-center justify-between shadow-md origin-left transition-transform group-hover:scale-105 delay-150">
                                <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-full bg-purple-500/20 flex items-center justify-center text-purple-400"><Icon name="storefront" /></div>
                                    <div><p className="text-white font-bold text-sm">Loja de Roupas</p><p className="text-emerald-400 text-xs text-left">Conectado (55419777...)</p></div>
                                </div>
                                <Icon name="check_circle" className="text-emerald-500" size={20} />
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            {/* Como Funciona Section (Detailed Step-by-Step) */}
            <section id="como-funciona" className="py-32 bg-emerald-950/20 border-y border-emerald-900/30 relative overflow-hidden">
                <div className="absolute top-1/2 left-0 w-[500px] h-[500px] bg-emerald-600/10 rounded-full blur-[150px] pointer-events-none" />

                <div className="max-w-7xl mx-auto px-6 relative z-10">
                    <div className="flex flex-col lg:flex-row items-center gap-16">
                        <div className="flex-1 lg:pr-12">
                            <h2 className="text-4xl md:text-5xl font-black mb-6">Configuração imediata.<br />Resultados no 1º dia.</h2>
                            <p className="text-slate-400 text-lg mb-12">Não é necessário saber programar para montar seu exército de vendas. Nossa interface é desenhada no modelo "apertar e rodar".</p>

                            <div className="space-y-10 relative before:absolute before:inset-0 before:ml-7 before:-translate-x-px md:before:mx-auto md:before:translate-x-0 before:h-full before:w-0.5 before:bg-gradient-to-b before:from-emerald-500 before:to-slate-800">
                                {[
                                    { step: '1', title: 'Conecte sua Linha', icon: 'qr_code_scanner', desc: 'Um QR Code será exibido no seu painel. Leia-o com o WhatsApp Oficial do seu celular. Conexão feita em 3 segundos, sem APIs complicadas do Meta.' },
                                    { step: '2', title: 'Dê Vida a sua Inteligência', icon: 'psychology', desc: 'No menu Personalidade, cole informações da sua empresa. "Você se chama Maria, vende Roupas Finas, o prazo de entrega é 2 dias...".' },
                                    { step: '3', title: 'Veja o Milagre (Modo Piloto)', icon: 'auto_graph', desc: 'Assista a tela de chats ao vivo. A IA responde perfeitamente, os leads aparecem sozinhos no CRM e as vendas começam a cair na sua conta.' }
                                ].map((item, i) => (
                                    <div key={i} className="relative flex items-center justify-between md:justify-normal md:odd:flex-row-reverse group is-active">
                                        <div className="w-14 h-14 rounded-full bg-[#020617] text-emerald-400 flex items-center justify-center font-black shrink-0 border-4 border-slate-800 z-10 shadow-xl group-hover:border-emerald-500 transition-colors md:order-1 md:my-0 mt-2 absolute md:relative left-0 md:left-1/2 md:-translate-x-1/2">
                                            <Icon name={item.icon} size={24} />
                                        </div>
                                        <div className="w-full md:w-[calc(50%-3rem)] ml-20 md:ml-0 p-6 bg-slate-900 border border-white/5 rounded-2xl shadow-lg group-hover:bg-slate-800/80 transition-all md:odd:text-right">
                                            <h4 className="text-xl font-bold mb-2 text-white flex items-center gap-2 md:odd:flex-row-reverse">
                                                <span className="bg-emerald-500/10 text-emerald-400 text-xs px-2 py-0.5 rounded font-black">Passo {item.step}</span>
                                                {item.title}
                                            </h4>
                                            <p className="text-slate-400 text-sm leading-relaxed">{item.desc}</p>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Visual Right side */}
                        <div className="flex-1 w-full bg-slate-900/80 rounded-[2rem] p-6 lg:p-10 border border-white/10 shadow-2xl relative overflow-hidden group">
                            <div className="absolute inset-0 bg-gradient-to-br from-emerald-500/5 to-transparent" />
                            <h3 className="font-bold text-xl mb-6 relative z-10 flex items-center gap-2"><Icon name="terminal" className="text-emerald-500" /> Logs do Core (Multi Bot)</h3>

                            <div className="space-y-4 font-mono text-[13px] relative z-10 opacity-80 group-hover:opacity-100 transition-opacity">
                                <div className="text-emerald-400 border-l-2 border-emerald-500 pl-3">INFO: Conexão WhatsApp estabelecida (551199999999)</div>
                                <div className="text-blue-400 border-l-2 border-blue-500 pl-3">LLM: Contexto "Vendedora de Roupas" carregado (402 tokens)</div>
                                <div className="text-slate-300 border-l-2 border-slate-500 pl-3">MSG IN [14:02:11]: "Quais as cores do vestido floral?"</div>
                                <div className="text-purple-400 border-l-2 border-purple-500 pl-3">API: Processando resposta IA (DeepSeek V3)...</div>
                                <div className="text-emerald-400 border-l-2 border-emerald-500 pl-3 font-semibold">MSG OUT [14:02:18]: "Temos o floral nas cores Azul Serenity e Rosa Bebê! Qual você prefere que eu separe? 👗"</div>
                                <div className="text-amber-400 border-l-2 border-amber-500 pl-3">CRM: Contato Adicionado ao Kanban: "Lead Morno"</div>
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            {/* Testimonials (Depoimentos) */}
            <section id="depoimentos" className="py-32 relative">
                <div className="max-w-7xl mx-auto px-6">
                    <div className="text-center mb-20">
                        <h2 className="text-4xl font-black mb-4">Negócios Transformados</h2>
                        <p className="text-slate-400 text-lg">Não acredite apenas em nossas palavras. Veja os resultados na prática.</p>
                    </div>

                    <div className="grid md:grid-cols-3 gap-6">
                        {[
                            { text: "Antes eu demorava 40 minutos para responder orçamentos e perdia vendas para o concorrente. Hoje a IA Multi Bot fecha 60% das vendas de madrugada enquanto estou dormindo. Bizarro o nível da tecnologia.", author: "Carlos Sampaio", role: "Gestor de Hamburgueria", img: "https://images.unsplash.com/photo-1560250097-0b93528c311a?ixlib=rb-4.0.3&auto=format&fit=crop&w=150&q=80" },
                            { text: "Meu modelo de agência faturou 3x mais quando passei a plugar os clientes no Painel Multi Bot. Eu crio uma instância isolada da IA para cada clínica e cobro mensalidade deles. Sem dores de cabeça com bloqueio.", author: "Amanda Ribeiro", role: "Dona de Agência SaaS", img: "https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?ixlib=rb-4.0.3&auto=format&fit=crop&w=150&q=80" },
                            { text: "Usávamos 4 softwares que viviam caindo. Centralizamos tudo no Master Admin da Multi Bot e agora o bot agenda e confere no nosso Kanban. Nossa retenção de clientes do provedor aumentou absurdamente.", author: "Ricardo Moura", role: "Diretor Comercial Telecom", img: "https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?ixlib=rb-4.0.3&auto=format&fit=crop&w=150&q=80" }
                        ].map((dep, i) => (
                            <div key={i} className="bg-slate-900 border border-white/5 p-8 rounded-3xl relative">
                                <Icon name="format_quote" size={48} className="absolute top-6 right-6 text-white/5" />
                                <div className="flex text-amber-400 mb-6">
                                    <Icon name="star" size={20} /><Icon name="star" size={20} /><Icon name="star" size={20} /><Icon name="star" size={20} /><Icon name="star" size={20} />
                                </div>
                                <p className="text-slate-300 text-[15px] leading-relaxed mb-8 italic">"{dep.text}"</p>
                                <div className="flex items-center gap-4">
                                    <img src={dep.img} alt={dep.author} className="w-12 h-12 rounded-full border-2 border-emerald-500/30" />
                                    <div>
                                        <h4 className="font-bold text-white text-sm">{dep.author}</h4>
                                        <p className="text-slate-500 text-xs">{dep.role}</p>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* Author Section */}
            <section className="py-24 bg-gradient-to-br from-emerald-950/20 to-slate-900 border-y border-emerald-900/30 relative overflow-hidden">
                <div className="absolute bottom-0 right-0 w-[400px] h-[400px] bg-emerald-600/10 rounded-full blur-[120px] pointer-events-none" />
                <div className="max-w-7xl mx-auto px-6 relative z-10">
                    <div className="flex flex-col md:flex-row items-center gap-12 md:gap-20">
                        {/* Imagem do Autor com Efeitos de Profundidade */}
                        <div className="w-full md:w-5/12 shrink-0 relative">
                            <div className="absolute inset-0 bg-emerald-500/20 rounded-full blur-3xl transform -translate-y-8 scale-90" />
                            <div className="relative aspect-[3/4] sm:aspect-square overflow-hidden rounded-[2rem] border-2 border-white/5 shadow-2xl bg-[#020617] group">
                                <img
                                    src="/author.png"
                                    alt="Autor e Desenvolvedor"
                                    className="w-full h-full object-cover object-[center_20%] group-hover:scale-105 transition-transform duration-700"
                                />
                                <div className="absolute bottom-0 inset-x-0 h-1/3 bg-gradient-to-t from-[#020617] to-transparent" />
                                <div className="absolute bottom-6 left-6 right-6">
                                    <h4 className="font-black text-2xl text-white drop-shadow-lg">CEO & Arquiteto</h4>
                                    <p className="text-emerald-400 font-bold text-sm">Criador da Multi Bot AI</p>
                                </div>
                            </div>
                        </div>

                        {/* Texto e Autoridade */}
                        <div className="flex-1">
                            <h2 className="text-4xl md:text-5xl font-black mb-6 leading-tight">Assinado por quem entende de <span className="text-emerald-400">Escala e Código.</span></h2>
                            <p className="text-slate-300 text-lg mb-6 leading-relaxed">
                                "Eu cansei de ver empreendedores locais lutando para gerir centenas de mensagens no WhatsApp manualmente, perdendo vendas por estarem ocupados ou dormindo."
                            </p>
                            <p className="text-slate-400 text-lg mb-10 leading-relaxed font-medium">
                                Construí a Multi Bot AI com um único objetivo: transformar um número comum de WhatsApp em um ativo empresarial que fatura no automático. Se o seu concorrente descansa, sua IA continua vendendo e agendando.
                            </p>

                            <div className="grid grid-cols-2 gap-6 pb-6 border-b border-white/5">
                                <div>
                                    <div className="text-3xl font-black text-white mb-1">+10 ANOS</div>
                                    <div className="text-xs text-slate-500 font-bold uppercase tracking-wider">De Tecnologia e Código</div>
                                </div>
                                <div>
                                    <div className="text-3xl font-black text-white mb-1">Missão</div>
                                    <div className="text-xs text-slate-500 font-bold uppercase tracking-wider">Democratizar IA para Lojistas</div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            {/* Planos Section (Preços Clássicos SaaS) */}
            <section id="precos" className="py-32 relative bg-slate-900/30 border-y border-white/5">
                <div className="absolute top-1/2 right-0 w-[600px] h-[600px] bg-emerald-700/10 rounded-full blur-[150px] pointer-events-none" />

                <div className="max-w-7xl mx-auto px-6 relative z-10">
                    <div className="text-center mb-20">
                        <h2 className="text-4xl md:text-5xl font-black mb-4">Investimento que se paga no primeiro dia.</h2>
                        <p className="text-slate-400 text-lg">Assine após suas 24 horas de Teste Livre. Transparência total e sem taxas de setup.</p>
                    </div>

                    <div className="grid md:grid-cols-3 gap-8 max-w-6xl mx-auto items-center">
                        {/* Plano Mensal */}
                        <div className="glass-card rounded-[2rem] p-8 flex flex-col hover:border-white/20 transition-all">
                            <h3 className="text-2xl font-bold mb-2">Plano Mensal</h3>
                            <div className="text-5xl font-black mb-1 text-white">{formatPrice(prices.monthly)}<span className="text-lg text-slate-500 font-medium">/mês</span></div>
                            <p className="text-slate-400 text-sm mb-8 border-b border-white/10 pb-8">Renovação flexível mês a mês.</p>

                            <ul className="space-y-4 flex-1 mb-8">
                                {['Todas as Funções 100% Liberadas', 'IA OpenRouter (GPT-4o/Claude)', 'CRM Kanban & Disparador', 'Agendamentos & Catálogo', 'Suporte via Chat'].map((item, i) => (
                                    <li key={i} className="flex gap-3 text-sm text-slate-300 items-start">
                                        <Icon name="check_circle" className="text-slate-500 shrink-0 mt-0.5" size={18} /> {item}
                                    </li>
                                ))}
                            </ul>
                            <button
                                onClick={() => {
                                    localStorage.setItem('@multbot_selected_plan', 'monthly');
                                    onRegister();
                                }}
                                className="w-full py-4 rounded-xl border border-white/20 hover:bg-white/10 transition-colors font-bold text-white"
                            >
                                Criar Conta Grátis
                            </button>
                        </div>

                        {/* Plano Semestral - Destacado */}
                        <div className="bg-gradient-to-b from-[#064e3b] to-[#022c22] border-2 border-emerald-500 rounded-[2.5rem] p-10 flex flex-col relative transform md:-translate-y-6 shadow-2xl shadow-emerald-500/20">
                            <div className="absolute -top-4 left-1/2 -translate-x-1/2 bg-gradient-to-r from-emerald-400 to-emerald-600 text-white px-6 py-1.5 rounded-full text-xs font-black uppercase tracking-wider shadow-lg">
                                Mais Inteligente{saving > 0 && ` (${saving}% OFF)`}
                            </div>
                            <h3 className="text-2xl font-bold mb-2 text-white">Plano Semestral</h3>
                            <div className="flex items-baseline gap-2 mb-1">
                                <span className="text-5xl font-black text-emerald-400">{formatPrice(prices.semiannual)}</span>
                                <span className="text-slate-300 font-medium line-through scale-90 opacity-60">{formatPrice(prices.monthly * 6)}</span>
                            </div>
                            <p className="text-emerald-100/70 text-sm mb-8 border-b border-white/10 pb-8">Garante 6 meses de estabilidade e recursos VIP.</p>

                            <ul className="space-y-4 flex-1 mb-10">
                                {['Todas as Funções 100% Liberadas', 'IA OpenRouter (GPT-4o/Claude)', 'CRM Kanban & Disparador', 'Agendamentos & Catálogo', 'Suporte Master Prioritário'].map((item, i) => (
                                    <li key={i} className="flex gap-3 text-sm text-white font-medium items-start">
                                        <Icon name="verified" className="text-emerald-400 shrink-0 mt-0.5" size={20} /> {item}
                                    </li>
                                ))}
                            </ul>
                            <button
                                onClick={() => {
                                    localStorage.setItem('@multbot_selected_plan', 'semiannual');
                                    onRegister();
                                }}
                                className="w-full py-5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 transition-colors font-black text-slate-900 shadow-[0_0_30px_-5px_rgba(16,185,129,0.5)] hover:scale-105 active:scale-100"
                            >
                                Começar 24 Horas Vips Grátis
                            </button>
                        </div>

                        {/* Plano Anual */}
                        <div className="glass-card rounded-[2rem] p-8 flex flex-col hover:border-white/20 transition-all">
                            <h3 className="text-2xl font-bold mb-2">Plano Anual</h3>
                            <div className="text-5xl font-black mb-1 text-white">{formatPrice(prices.annual)}<span className="text-lg text-slate-500 font-medium">/ano</span></div>
                            <p className="text-slate-400 text-sm mb-8 border-b border-white/10 pb-8">Desconto extremo (50% OFF). Profissionais.</p>

                            <ul className="space-y-4 flex-1 mb-8">
                                {['Todas as Funções 100% Liberadas', 'IA OpenRouter (Melhores Modelos)', 'Consultoria VIP Estratégica', 'Suporte Direto 24/7', 'Isento de Reajustes Anuais'].map((item, i) => (
                                    <li key={i} className="flex gap-3 text-sm text-slate-300 items-start">
                                        <Icon name="check_circle" className="text-slate-500 shrink-0 mt-0.5" size={18} /> {item}
                                    </li>
                                ))}
                            </ul>
                            <button
                                onClick={() => {
                                    localStorage.setItem('@multbot_selected_plan', 'annual');
                                    onRegister();
                                }}
                                className="w-full py-4 rounded-xl border border-white/20 hover:bg-white/10 transition-colors font-bold text-white"
                            >
                                Criar Conta Grátis
                            </button>
                        </div>
                    </div>
                </div>
            </section>

            {/* FAQ Area (Accordion Real) */}
            <section id="faq" className="py-32 relative">
                <div className="max-w-3xl mx-auto px-6">
                    <div className="text-center mb-16">
                        <Icon name="live_help" size={48} className="text-emerald-500/50 mb-6 mx-auto" />
                        <h2 className="text-4xl font-black mb-4">Dúvidas Frequentes (FAQ)</h2>
                        <p className="text-slate-400">Resolvemos os maiores tabus das automações de WhatsApp.</p>
                    </div>

                    <div className="space-y-4">
                        <FaqItem
                            question="Preciso de um computador ligado 24 horas?"
                            answer="Não! Diferente dos softwares legados que precisavam matar seu PC, nosso sistema roda em Nuvem (Cloud) no pacote de Servidores, mas acessada via seu Desktop/Browser. O WhatsApp fica conectado 24 horas por dia sem consumir sua luz."
                        />
                        <FaqItem
                            question="Meu número corre risco de Banimento do Mark Zuckerberg?"
                            answer="O risco ZERO não existe em automações extra-oficiais, porém, a Multi Bot AI possui a engine antiban mais sofisticada de 2026. A IA simula digitação (typing), lê a mensagem, dá tempos de pausa reais e o sistema de disparo intercala os envios. Hoje a taxa de queda de nossos clientes aproxima-se de 0%."
                        />
                        <FaqItem
                            question="E se a IA halucinar ou falar besteira para o cliente?"
                            answer="A Inteligência utiliza Prompts Estritos de Sistema. No módulo de Personalidade, você crava as regras (ex: NUNCA crie promoções, NUNCA altere os valores da tabela). Além disso, nosso Live Chat permite intervenção cirúrgica com apenas 1 clique."
                        />
                        <FaqItem
                            question="Quais as formas de pagamento do PayWall/Assinatura?"
                            answer="Após as 24 horas gratuitas de experiência, o seu painel abrirá nossa Barreira de Cobrança 100% segura provida pela Efí Pay (Ex-Gerencianet). O pagamento ocorre exclusivamente via PIX QR Code ou Pix Copia/Cola para liberação automática e instantânea."
                        />
                        <FaqItem
                            question="Como conecto o cérebro da Inteligência Artificial?"
                            answer="O Multi Bot AI se conecta via API do OpenRouter, um portal que unifica os modelos mais poderosos do mundo. Você pode escolher entre GPT-4o, Claude 3.5 Sonnet ou Gemini 1.5 Pro. Basta inserir sua chave e o bot assume a personalidade que você definir, com raciocínio de ponta e custo reduzido por token."
                        />
                    </div>
                </div>
            </section>

            {/* CTF Final Footer Pre-area */}
            <section className="py-24 bg-gradient-to-r from-emerald-900 to-[#020617] text-center px-6 border-t border-emerald-500/20">
                <div className="max-w-4xl mx-auto">
                    <h2 className="text-3xl md:text-5xl font-black mb-6 text-white drop-shadow-lg">A Era do Atendente Humano Lento Acabou.</h2>
                    <p className="text-emerald-100/80 text-lg md:text-xl mb-10 max-w-2xl mx-auto font-medium">As maiores agências já estão escalando enquanto você está perdendo horas respondendo "Bom dia, qual o valor?". Automatize hoje.</p>

                    <button
                        onClick={onRegister}
                        className="px-10 py-5 bg-white text-[#064e3b] rounded-full font-black text-xl shadow-[0_20px_50px_rgba(255,255,255,0.15)] hover:scale-105 transition-all flex items-center justify-center gap-3 mx-auto"
                    >
                        Criar Conta Gratuita <Icon name="arrow_forward" />
                    </button>
                    <p className="mt-6 text-emerald-400/80 text-sm font-bold uppercase tracking-widest flex items-center justify-center gap-2 text-center flex-wrap"><Icon name="verified_user" size={16} /> 24 Horas de Acesso VIP. Sem Limitações e com Tudo Liberado. Sem Cartão de Crédito.</p>
                </div>
            </section>

            {/* Footer */}
            <footer className="py-12 bg-[#020617] border-t border-white/5">
                <div className="max-w-7xl mx-auto px-6 flex flex-col md:flex-row items-center justify-between gap-6">
                    <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg bg-emerald-500/10 flex items-center justify-center text-emerald-500">
                            <Icon name="smart_toy" size={20} />
                        </div>
                        <span className="font-bold text-lg tracking-tight">Multi Bot <span className="text-emerald-400">AI</span></span>
                    </div>

                    <div className="text-slate-500 text-sm text-center font-medium">
                        © {new Date().getFullYear()} Desenvolvido pela Equipe Conecta Campos.<br />
                        Todos os direitos reservados à Inovação.
                    </div>

                    <div className="flex gap-3">
                        {['instagram', 'youtube', 'mail'].map((net, i) => (
                            <a key={i} href="#" className="w-10 h-10 rounded-full bg-slate-800 hover:bg-emerald-500 flex items-center justify-center text-slate-400 hover:text-white transition-colors duration-300">
                                <Icon name={net === 'mail' ? net : 'link'} size={18} />
                            </a>
                        ))}
                    </div>
                </div>
            </footer>

            {/* CTA Flutuante Mobile */}
            <div className="fixed bottom-0 left-0 right-0 sm:hidden z-[40] p-4 bg-[#020617]/80 backdrop-blur-xl border-t border-white/5 flex gap-3">
                <button onClick={onLogin} className="flex-1 py-3.5 border border-white/10 rounded-2xl font-bold text-white text-sm">Login</button>
                <button
                    onClick={() => { localStorage.removeItem('@multbot_selected_plan'); onRegister(); }}
                    className="flex-[2] py-3.5 bg-emerald-600 hover:bg-emerald-500 rounded-2xl font-black text-white text-sm shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2"
                >
                    <Icon name="rocket_launch" size={18} /> Iniciar Grátis Agora
                </button>
            </div>
        </div>
    );
};
