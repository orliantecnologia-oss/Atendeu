import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ApiConfig } from '../ApiConfig';
import { ApiIntegration } from '../ApiIntegration';

vi.mock('../../../hooks/useSocket', () => ({ useSocket: () => ({ emit: vi.fn() }) }));
vi.mock('../../../services/api', () => ({
    getApiUrl: (path: string) => path,
    authFetch: async () =>
        new Response(
            JSON.stringify([{ id: 'loja', name: 'Loja', webhookEnabled: true, status: { connected: false, qr: null } }])
        )
}));

beforeEach(() => {
    vi.useFakeTimers();
});
afterEach(() => {
    vi.useRealTimers();
});

// A lista de bots recarrega a cada 10 s; isso apagava a chave colada antes de salvar.
test.each([
    ['chave da OpenRouter', ApiConfig, 'sk-or-v1-...'],
    ['webhook na Configuração de API', ApiConfig, 'https://seu-sistema.com/webhook'],
    ['webhook em Desenvolvedores & API', ApiIntegration, /https?:\/\//]
])('%s: o texto digitado sobrevive à recarga automática', async (_, Screen, placeholder) => {
    render(<Screen />);
    await act(() => vi.advanceTimersByTimeAsync(0));
    fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value: 'https://digitado.exemplo' } });
    await act(() => vi.advanceTimersByTimeAsync(10500));
    expect((screen.getByPlaceholderText(placeholder) as HTMLInputElement).value).toBe('https://digitado.exemplo');
});
