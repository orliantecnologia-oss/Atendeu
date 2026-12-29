/** Imita só o que o Espaço usa do SDK do Muse, que não é público: serve aos testes e à checagem de tipos. */
import { z } from 'zod';
export { z };

type Contrato = { request: z.ZodType; response: z.ZodType; timeoutMs: number };
type Contratos = Record<string, Contrato>;

export interface Ctx {
    viewer?: { isOwner: boolean };
    executePrivileged<C extends Contrato>(contrato: C, args: z.infer<C['request']>): Promise<z.infer<C['response']>>;
}
export interface Acao<Q extends z.ZodType, R extends z.ZodType> {
    request: Q;
    response: R;
    privileged?: unknown[];
    handler(ctx: Ctx, args: z.infer<Q>): Promise<z.infer<R>>;
}
export type ActionsModule = Record<string, Acao<any, any>>;

export const defineAction = <Q extends z.ZodType, R extends z.ZodType>(acao: Acao<Q, R>) => acao;
export const definePrivilegedContracts = <C extends Contratos>(contratos: C) => contratos;
export const definePrivilegedHandlers = <C extends Contratos>(
    _contratos: C,
    handlers: { [K in keyof C]: (args: z.infer<C[K]['request']>) => z.infer<C[K]['response']> | Promise<z.infer<C[K]['response']>> }
) => handlers;
