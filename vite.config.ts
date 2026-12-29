import path from 'path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
    base: './',
    server: {
        port: 3000,
        host: '127.0.0.1',
        proxy: {
            '/api': {
                target: 'http://127.0.0.1:3701',
                changeOrigin: true,
                secure: false
            },
            '/uploads': 'http://127.0.0.1:3701',
            '/socket.io': {
                target: 'http://127.0.0.1:3701',
                ws: true,
                changeOrigin: true
            }
        }
    },
    plugins: [react()],
    resolve: {
        // O SDK dos Espaços só existe na máquina do Muse: os testes usam uma imitação.
        alias: [
            { find: '@hatch/space-sdk/client', replacement: path.resolve(import.meta.dirname, 'tests/unit/sdk-cliente-de-teste.ts') },
            { find: '@hatch/space-sdk', replacement: path.resolve(import.meta.dirname, 'tests/unit/sdk-de-teste.ts') },
            { find: '@space/privileged', replacement: path.resolve(import.meta.dirname, 'espaco/server/src/privileged.ts') }
        ]
    },
    build: {
        outDir: 'painel', // vai pronto no repositório: a máquina do Muse não precisa compilar
        rolldownOptions: {
            output: {
                // Bibliotecas em arquivos próprios continuam no cache do navegador entre atualizações.
                codeSplitting: {
                    groups: [
                        { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
                        { name: 'charts', test: /node_modules[\\/](recharts|d3-)/ }
                    ]
                }
            }
        }
    },
    test: {
        globals: true,
        environment: 'jsdom',
        setupFiles: './src/test/setup.ts',
        exclude: ['**/node_modules/**', '**/painel/**', 'tests/e2e/**', 'server/**']
    }
});
