import type { ErrorKind } from '@/core/errors';

/**
 * Los únicos campos que un registro puede llevar (CLAUDE.md, regla 4; ADR 0021). Es una LISTA CERRADA: el tipo impide escribir
 * otra clave y, aunque un `as` lo esquive, `sanitizeFields` descarta en ejecución cualquier clave que no esté aquí. Cada campo
 * describe un fallo o una medida técnica: nunca lo que escribió la persona ni un valor de salud (peso, medidas, notas, correo,
 * nombre…). Un campo nuevo se añade aquí, en `redact.ts` y con su motivo en el ADR, y pasa por revisión.
 */
export type LogFields = {
  /** Código de `AppError` (`network`, `invitation_expired`…) o de otro fallo propio. */
  readonly code?: string | undefined;
  readonly kind?: ErrorKind | undefined;
  /** De qué parte vino (`auth`, `postgrest`, `storage`, `functions`, `network`). */
  readonly source?: string | undefined;
  /** Nombre de la clase del error (`TypeError`, `AuthApiError`). */
  readonly name?: string | undefined;
  /** Un motivo corto y fijo escrito en el código (`timeout`, `not_available`), jamás texto de un error ajeno. */
  readonly reason?: string | undefined;
  /** Código del servidor (SQLSTATE `42501`, `PGRST116`). */
  readonly serverCode?: string | undefined;
  /** Estado HTTP. */
  readonly status?: number | undefined;
  readonly attempt?: number | undefined;
  readonly count?: number | undefined;
  readonly durationMs?: number | undefined;
  readonly retryable?: boolean | undefined;
};

/** Lo que de verdad se envía a un destino: ya filtrado. */
export type SafeFields = Readonly<Record<string, string | number | boolean>>;
