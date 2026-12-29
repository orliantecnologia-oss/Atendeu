const API_BASE_URL = (import.meta as any).env?.VITE_API_URL || '';

export const getApiUrl = (path: string): string => {
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    return `${API_BASE_URL}${cleanPath}`;
};

export const getSocketUrl = (): string => API_BASE_URL;

const TOKEN_KEY = '@multbot_token';

export const getToken = (): string | null => localStorage.getItem(TOKEN_KEY);
export const setToken = (token: string): void => localStorage.setItem(TOKEN_KEY, token);

export const clearSession = (): void => localStorage.removeItem(TOKEN_KEY);

/** fetch para a API do MultBot. Não use com endereços externos: o token iria junto. */
export const authFetch = async (url: string, options: RequestInit = {}): Promise<Response> => {
    const token = getToken();
    const headers = new Headers(options.headers);
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const res = await fetch(url, { ...options, headers });

    // Compara o token: uma resposta atrasada não pode derrubar um login recém-feito.
    if (res.status === 401 && token && token === getToken()) {
        clearSession();
        window.location.reload();
    }
    return res;
};

/** Mensagem de erro enviada pelo servidor, ou o texto padrão. */
export const readError = async (res: Response, fallback: string): Promise<string> => {
    const body = await res.json().catch(() => null);
    return typeof body?.error === 'string' ? body.error : fallback;
};

export const apiFetch = async <T = any>(
    path: string,
    options?: RequestInit
): Promise<T> => {
    const url = getApiUrl(path);
    const res = await authFetch(url, {
        ...options,
        headers: {
            'Content-Type': 'application/json',
            ...options?.headers,
        },
    });

    if (!res.ok) {
        throw new Error(await readError(res, `Erro ${res.status} no servidor.`));
    }

    return res.json();
};

export const apiPost = <T = any>(path: string, body: any, options?: RequestInit): Promise<T> =>
    apiFetch<T>(path, { method: 'POST', body: JSON.stringify(body), ...options });

export const apiPut = <T = any>(path: string, body: any, options?: RequestInit): Promise<T> =>
    apiFetch<T>(path, { method: 'PUT', body: JSON.stringify(body), ...options });

export const apiDelete = <T = any>(path: string, options?: RequestInit): Promise<T> =>
    apiFetch<T>(path, { method: 'DELETE', ...options });
