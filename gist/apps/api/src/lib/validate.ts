import type { ZodType } from 'zod';
/** Parses with Zod; a ZodError becomes a 400 via the error handler. */
export const parse = <T>(schema: ZodType<T>, data: unknown): T => schema.parse(data);
