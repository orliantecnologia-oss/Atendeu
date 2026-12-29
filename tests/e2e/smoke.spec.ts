import fs from 'fs';
import path from 'path';
import { test, expect } from '@playwright/test';

test('entrar, painel do Muse e navegação', async ({ page, request }) => {
    expect((await request.get('/api/sessions')).status()).toBe(401);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (m) => m.type() === 'error' && /Content Security Policy/.test(m.text()) && errors.push(m.text()));

    await page.goto('/');
    await expect(page).toHaveTitle(/MultBot/);
    const senha = fs.readFileSync(path.join(process.env.MULTBOT_E2E!, 'acesso.txt'), 'utf8').match(/senha:\s*(\S+)/i)![1];
    await page.getByLabel('Senha').fill(senha);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByRole('button', { name: 'Mostrar QR Code' })).toBeVisible();

    await page.getByRole('button', { name: /Conecte com um código/ }).click();
    await page.getByLabel(/Número deste WhatsApp/).fill('123');
    await page.getByRole('button', { name: 'Gerar código' }).click();
    await expect(page.getByRole('alert')).toContainText('DDD');

    for (const tab of ['whatsapp-bot', 'personality', 'api-config', 'live-chat', 'leads', 'calendar', 'catalog', 'reports', 'broadcast', 'radar', 'automations', 'ai-evolution', 'protection', 'api-integration', 'muse']) {
        await page.evaluate((id) => window.dispatchEvent(new CustomEvent('navigate-to-tab', { detail: id })), tab);
        await expect(page.getByText(/algo deu errado/i)).toHaveCount(0);
        await page.waitForTimeout(300);
    }
    expect(errors).toEqual([]);
});
