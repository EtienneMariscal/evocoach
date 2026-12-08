import { AppError, type AppErrorCode } from '@/core/errors';
import { createEntry, type OutboxEntry } from '@/core/offline';

/** Un instante fijo para las pruebas de la outbox (milisegundos Unix). */
export const NOW = 1_800_000_000_000;

/** Una fila de la outbox en el estado que se pida: lo que no se diga, a los valores de una fila recién creada en `NOW`. */
export function entry(overrides: Partial<OutboxEntry> = {}): OutboxEntry {
  return {
    ...createEntry(
      {
        id: 'row-1',
        userId: 'user-1',
        entity: 'weight',
        entityKey: 'weight:2026-12-08',
        op: 'upsert',
        payload: '{"valueKg":72.5}',
      },
      NOW,
    ),
    ...overrides,
  };
}

/** Un fallo real de la app (un `AppError`, lo que da `mapSupabaseError`), con el SQLSTATE y el estado HTTP que se pidan. */
export function failureOf(
  code: AppErrorCode,
  cause: { code?: string; status?: number } = {},
): AppError {
  return new AppError(code, { source: 'postgrest', ...cause });
}
