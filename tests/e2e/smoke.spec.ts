import { test, expect } from '@playwright/test';

test('cadastro, navegação e criação de bot', async ({ page, request }) => {
    const blocked = await request.get('/api/sessions');
    expect(blocked.status()).toBe(401);

    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));

    const account = await request.post('/api/auth/register', {
        data: { name: 'Loja Teste', email: 'e2e@test.local', password: 'senha-de-teste' }
    });
    expect(account.status()).toBe(201);
    const { token } = await account.json();
    const bot = await request.post('/api/sessions', {
        headers: { Authorization: `Bearer ${token}` },
        data: { id: 'bot_e2e' }
    });
    expect(bot.status()).toBe(201);

    await page.goto('/');
    await expect(page).toHaveTitle(/MultBot/);
    await page.evaluate((value) => localStorage.setItem('@multbot_token', value), token);
    await page.reload();
    await expect(page.locator('aside').first()).toBeVisible();

    for (const tab of ['whatsapp-bot', 'live-chat', 'leads', 'calendar', 'catalog', 'reports', 'broadcast', 'radar', 'automations', 'ai-evolution', 'protection', 'api-integration']) {
        await page.evaluate((id) => window.dispatchEvent(new CustomEvent('navigate-to-tab', { detail: id })), tab);
        await expect(page.getByText(/algo deu errado/i)).toHaveCount(0);
        await page.waitForTimeout(300);
    }
    expect(errors).toEqual([]);
});
