import type { z } from 'zod';
import type { ActionsModule } from './sdk-de-teste';

export const createActionClient = <A extends ActionsModule>() =>
    ({}) as { [K in keyof A]: (args: z.infer<A[K]['request']>) => Promise<z.infer<A[K]['response']>> };
