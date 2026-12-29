import React, { ReactNode } from 'react';
import { TelemetryService } from '../services/telemetry';

interface ErrorBoundaryProps {
    children: ReactNode;
}

interface ErrorBoundaryState {
    hasError: boolean;
    error: Error | null;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
    public state: ErrorBoundaryState = {
        hasError: false,
        error: null
    };

    static getDerivedStateFromError(error: Error): ErrorBoundaryState {
        return { hasError: true, error };
    }

    componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
        TelemetryService.log('error', 'UI Crash detected by ErrorBoundary', { error, errorInfo });
    }

    render() {
        if (this.state.hasError) {
            return (
                <div className="flex flex-col items-center justify-center min-h-screen bg-gray-50 dark:bg-gray-900 p-6 text-center">
                    <div className="bg-white dark:bg-gray-800 p-8 rounded-2xl shadow-xl max-w-md w-full border border-red-200 dark:border-red-900">
                        <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">Ops! Algo deu errado.</h1>
                        <p className="text-gray-600 dark:text-gray-300 mb-6">
                            Encontramos um erro inesperado. Nossa equipe de engenharia já foi notificada
                            automaticamente.
                        </p>
                        <div className="bg-gray-100 dark:bg-gray-900 p-3 rounded-lg text-left text-xs font-mono text-red-600 mb-6 overflow-auto max-h-32">
                            {this.state.error?.toString()}
                        </div>
                        <button
                            onClick={() => window.location.reload()}
                            className="bg-purple-600 hover:bg-purple-700 text-white font-bold py-3 px-6 rounded-xl w-full transition-colors flex items-center justify-center gap-2"
                        >
                            Recarregar Aplicação
                        </button>
                    </div>
                </div>
            );
        }

        return <>{this.props.children}</>;
    }
}
