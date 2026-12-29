import React, { useState, useEffect } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PreferencesProvider, usePreferences } from './contexts/PreferencesContext';
import { ToastProvider, useToast } from './contexts/ToastContext';
import { useSocket } from './hooks/useSocket';
import { TelemetryService } from './services/telemetry';
import { isTabVisibleInModule, ActivityModule } from './utils/modules';

import { Icon } from './components/ui/Icon';
import { TopBar } from './components/layout/TopBar';
import { Sidebar } from './components/layout/Sidebar';
import { Loading } from './components/ui/Loading';
import { LoginGate } from './components/LoginGate';
import { CommandPalette } from './components/features/CommandPalette';
import { MobileBottomNav } from './components/layout/MobileBottomNav';

const Muse = React.lazy(() => import('./components/features/Muse').then((module) => ({ default: module.Muse })));

// Lazy Load Features to optimize initial bundle size
const Dashboard = React.lazy(() =>
    import('./components/features/Dashboard').then((module) => ({ default: module.Dashboard }))
);
const WhatsAppConfig = React.lazy(() =>
    import('./components/features/WhatsAppConfig').then((module) => ({ default: module.WhatsAppConfig }))
);
const PersonalityConfig = React.lazy(() =>
    import('./components/features/PersonalityConfig').then((module) => ({ default: module.PersonalityConfig }))
);
const ApiConfig = React.lazy(() =>
    import('./components/features/ApiConfig').then((module) => ({ default: module.ApiConfig }))
);
const ApiIntegration = React.lazy(() =>
    import('./components/features/ApiIntegration').then((module) => ({ default: module.ApiIntegration }))
);

const KnowledgeBaseConfig = React.lazy(() =>
    import('./components/features/KnowledgeBaseConfig').then((module) => ({ default: module.KnowledgeBaseConfig }))
);
const LeadsKanban = React.lazy(() =>
    import('./components/features/LeadsKanban').then((module) => ({ default: module.LeadsKanban }))
);
const ClientRegistration = React.lazy(() =>
    import('./components/features/ClientRegistration').then((module) => ({ default: module.ClientRegistration }))
);
const TestLab = React.lazy(() =>
    import('./components/features/TestLab').then((module) => ({ default: module.TestLab }))
);
const BulkSender = React.lazy(() =>
    import('./components/features/BulkSender').then((module) => ({ default: module.BulkSender }))
);
const LiveChat = React.lazy(() =>
    import('./components/features/LiveChat').then((module) => ({ default: module.LiveChat }))
);
const FollowUpConfig = React.lazy(() =>
    import('./components/features/FollowUpConfig').then((module) => ({ default: module.FollowUpConfig }))
);
const QuickReplyManager = React.lazy(() =>
    import('./components/features/QuickReplyManager').then((module) => ({ default: module.QuickReplyManager }))
);
const ScheduledCampaigns = React.lazy(() =>
    import('./components/features/ScheduledCampaigns').then((module) => ({ default: module.ScheduledCampaigns }))
);
const ReactiveFunnels = React.lazy(() =>
    import('./components/features/ReactiveFunnels').then((module) => ({ default: module.ReactiveFunnels }))
);
const CatalogManager = React.lazy(() =>
    import('./components/features/CatalogManager').then((module) => ({ default: module.CatalogManager }))
);
const OrderDashboard = React.lazy(() =>
    import('./components/features/OrderDashboard').then((module) => ({ default: module.OrderDashboard }))
);
const CalendarManager = React.lazy(() =>
    import('./components/features/CalendarManager').then((module) => ({ default: module.CalendarManager }))
);
const ReportingDashboard = React.lazy(() =>
    import('./components/features/ReportingDashboard').then((module) => ({ default: module.ReportingDashboard }))
);

const Radar = React.lazy(() =>
    import('./components/features/Radar').then((module) => ({ default: module.Radar }))
);
const Automations = React.lazy(() =>
    import('./components/features/Automations').then((module) => ({ default: module.Automations }))
);
const AIEvolution = React.lazy(() =>
    import('./components/features/AIEvolution').then((module) => ({ default: module.AIEvolution }))
);
const ProtectionConfig = React.lazy(() =>
    import('./components/features/ProtectionConfig').then((module) => ({ default: module.ProtectionConfig }))
);

type TabKey =
    | 'radar'
    | 'automations'
    | 'ai-evolution'
    | 'protection'
    | 'dashboard'
    | 'whatsapp-bot'
    | 'personality'
    | 'api-config'
    | 'knowledge'
    | 'leads'
    | 'test-lab'
    | 'broadcast'
    | 'client-registration'
    | 'live-chat'
    | 'follow-up'
    | 'reactive-funnels'
    | 'quick-replies'
    | 'scheduled-campaigns'
    | 'catalog'
    | 'orders'
    | 'calendar'
    | 'reports'
    | 'api-integration'
    | 'muse';

const AppContent: React.FC = () => {
    const [activeTab, setActiveTab] = useState<TabKey>('muse');
    const [sidebarOpen, setSidebarOpen] = useState(false);
    const { preferences } = usePreferences();
    const { showToast } = useToast();

    const activeModule = ((preferences as any).activeModule || 'default') as ActivityModule;

    // Ações pela conexão em tempo real não têm resposta HTTP; sem isto o erro passaria em silêncio.
    useSocket({ events: { actionError: ({ message }: { message: string }) => showToast(message, 'error', 6000) } });

    // Track App Load Performance (Observability)
    useEffect(() => {
        TelemetryService.trackEvent('App_Loaded', { tab: activeTab });
    }, []);

    // Redirect to dashboard when switching modules if current tab is not available
    useEffect(() => {
        if (!isTabVisibleInModule(activeTab, activeModule)) {
            setActiveTab('dashboard');
        }
    }, [activeModule]);

    // Listen for custom navigation events (e.g., from QuickReplySidebar)
    useEffect(() => {
        const handleNavigate = (e: Event) => {
            const customEvent = e as CustomEvent;
            const tab = customEvent.detail;
            if (tab) {
                setActiveTab(tab);
                setSidebarOpen(false); // Ensure sidebar is closed if navigation comes from inner component
            }
        };

        window.addEventListener('navigate-to-tab', handleNavigate);
        return () => window.removeEventListener('navigate-to-tab', handleNavigate);
    }, []);

    const renderContent = () => {
        switch (activeTab) {
            case 'muse':
                return <Muse />;
            case 'dashboard':
                return <Dashboard />;
            case 'whatsapp-bot':
                return <WhatsAppConfig />;
            case 'test-lab':
                return <TestLab />;
            case 'broadcast':
                return <BulkSender />;
            case 'personality':
                return <PersonalityConfig />;
            case 'api-config':
                return <ApiConfig />;
            case 'api-integration':
                return <ApiIntegration />;
            case 'knowledge':
                return <KnowledgeBaseConfig />;
            case 'leads':
                return <LeadsKanban />;
            case 'client-registration':
                return <ClientRegistration />;
            case 'live-chat':
                return <LiveChat />;
            case 'follow-up':
                return <FollowUpConfig />;
            case 'reactive-funnels':
                return <ReactiveFunnels />;
            case 'quick-replies':
                return <QuickReplyManager />;
            case 'scheduled-campaigns':
                return <ScheduledCampaigns />;
            case 'catalog':
                return <CatalogManager />;
            case 'orders':
                return <OrderDashboard />;
            case 'calendar':
                return <CalendarManager />;
            case 'radar':
                return <Radar />;
            case 'automations':
                return <Automations />;
            case 'ai-evolution':
                return <AIEvolution />;
            case 'protection':
                return <ProtectionConfig />;
            case 'reports':
                return <ReportingDashboard />;
            default:
                return <Dashboard />;
        }
    };

    return (
        <div className="flex h-screen bg-secondary dark:bg-dark-secondary transition-colors duration-300">
            <Sidebar
                activeTab={activeTab}
                onTabChange={(tab) => {
                    setActiveTab(tab as TabKey);
                    setSidebarOpen(false); // Close mobile sidebar on selection
                }}
                isOpen={sidebarOpen}
                onClose={() => setSidebarOpen(false)}
                onPrefs={() => { }}
            />
            <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
                <TopBar
                    title="MultBot"
                    onToggleSidebar={() => setSidebarOpen(true)}
                    onAdd={() => { }} // Disabled
                    hideAddButton={true}
                />
                <main className="flex-1 overflow-y-auto p-4 sm:p-6 pb-20 md:pb-6 custom-scrollbar relative">
                    <ErrorBoundary>
                        <React.Suspense fallback={<Loading />}>
                            {renderContent()}
                        </React.Suspense>
                    </ErrorBoundary>
                </main>
            </div>
            <MobileBottomNav activeTab={activeTab} onTabChange={(tab) => { setActiveTab(tab as TabKey); setSidebarOpen(false); }} />
            <CommandPalette onNavigate={(tab) => { setActiveTab(tab as TabKey); setSidebarOpen(false); }} />
        </div>
    );
};

const App = () => {
    return (
        <ErrorBoundary>
            <PreferencesProvider>
                <ToastProvider>
                    <LoginGate>
                        <AppContent />
                    </LoginGate>
                </ToastProvider>
            </PreferencesProvider>
        </ErrorBoundary>
    );
};

export default App;
