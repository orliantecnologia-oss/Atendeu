import fs from 'fs';
import os from 'os';
import path from 'path';
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
    testDir: './tests/e2e',
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 1 : 0,
    workers: 1,
    reporter: 'list',
    use: {
        baseURL: 'http://localhost:3000',
        trace: 'on-first-retry',
        // PW_CHANNEL=chrome (ou msedge) usa o navegador instalado, sem baixar o Chromium.
        channel: process.env.PW_CHANNEL
    },
    projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
    webServer: [
        {
            command: 'node server/index.js',
            url: 'http://localhost:3001/api/external/health',
            // Banco descartável: os testes nunca tocam nos dados reais.
            env: { USER_DATA_PATH: fs.mkdtempSync(path.join(os.tmpdir(), 'multbot-e2e-')), PORT: '3001' },
            reuseExistingServer: false
        },
        { command: 'npm run dev', url: 'http://localhost:3000', reuseExistingServer: false }
    ]
});
