import fs from 'fs';
import os from 'os';
import path from 'path';
import { defineConfig, devices } from '@playwright/test';

// Dados descartáveis: os testes nunca tocam nos reais. A variável leva a mesma pasta aos processos dos testes.
process.env.MULTBOT_E2E ??= fs.mkdtempSync(path.join(os.tmpdir(), 'multbot-e2e-'));
const url = 'http://127.0.0.1:3711';

export default defineConfig({
    testDir: './tests/e2e',
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 1 : 0,
    workers: 1,
    reporter: 'list',
    use: {
        baseURL: url,
        trace: 'on-first-retry',
        // PW_CHANNEL=chrome (ou msedge) usa o navegador instalado, sem baixar o Chromium.
        channel: process.env.PW_CHANNEL
    },
    projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
    // O próprio servidor entrega o painel compilado, como na máquina do Muse.
    webServer: { command: 'node server/index.js', url, env: { USER_DATA_PATH: process.env.MULTBOT_E2E, PORT: '3711' }, reuseExistingServer: false }
});
