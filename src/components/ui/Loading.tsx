import React from 'react';

export const Loading: React.FC = () => {
    return (
        <div className="flex flex-col items-center justify-center w-full h-full min-h-[400px] gap-4">
            <div className="animate-spin rounded-full h-12 w-12 border-t-4 border-b-4 border-primary dark:border-dark-primary"></div>
            <p className="text-text-secondary dark:text-dark-text-secondary text-sm animate-pulse">Carregando...</p>
        </div>
    );
};
