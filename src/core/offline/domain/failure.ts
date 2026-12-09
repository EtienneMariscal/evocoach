import type { AppErrorCode, ErrorKind } from '@/core/errors';

/**
 * Lo único que se mira de un fallo al enviar una fila: lo que da `mapSupabaseError` (un `AppError` lo cumple de forma
 * estructural). `cause.code` es el SQLSTATE o el código de PostgREST, y `cause.status`, el estado HTTP, si se sabe.
 */
export type OutboxFailure = {
  readonly kind: ErrorKind;
  readonly code: AppErrorCode;
  readonly cause?:
    | {
        readonly code?: string | undefined;
        readonly status?: number | undefined;
      }
    | undefined;
};

/**
 * Qué hacer con la fila tras un fallo (plan §3.5):
 *   retry      es pasajero (sin red, fallo del servidor, demasiadas peticiones): reintentar con espera creciente
 *   auth       la sesión no vale: renovarla y reintentar; si no se puede, la cola se pausa y se pide iniciar sesión (nunca se descarta)
 *   duplicate  el servidor ya la tiene: es un ÉXITO (las escrituras son idempotentes)
 *   permanent  el servidor la rechaza y repetirla no cambiará nada (RLS, clave foránea, dato inválido, plan archivado)
 *   uncertain  no se reconoce: se reintenta unas pocas veces y, si sigue igual, se trata como definitiva
 */
export type FailureClass = 'retry' | 'auth' | 'duplicate' | 'permanent' | 'uncertain';

/**
 * El fallo dice algo de TODOS los envíos, no de esta fila: sin conexión o con el límite de peticiones alcanzado. Seguir probando
 * con las demás filas solo gasta intentos y batería, así que el motor corta la tanda (a diferencia de un 5xx, que puede ser de una
 * sola fila y no debe frenar a las otras).
 */
export function isGlobalFailure(failure: OutboxFailure): boolean {
  return (
    classifyFailure(failure) === 'retry' &&
    (failure.kind === 'network' || failure.kind === 'rate_limited')
  );
}

/** Violación de clave única de PostgreSQL: la fila ya está. */
const UNIQUE_VIOLATION = '23505';
/** `insufficient_privilege`: una política de RLS o un trigger que rechaza la escritura. */
const INSUFFICIENT_PRIVILEGE = '42501';
const HTTP_UNAUTHORIZED = 401;
const HTTP_CONFLICT = 409;
/** Fallos de las RPC que significan «ya estaba hecho» (`submit_checkin` sobre un check-in ya enviado). */
const ALREADY_DONE_CODES: ReadonlySet<AppErrorCode> = new Set(['already_submitted']);

/**
 * Clasifica un fallo al enviar una fila de la outbox. Lo primero es lo que se sabe por el código de la base de datos, porque
 * el tipo (`kind`) a veces engaña:
 *   - `23505` (o un 409 sin código): ya estaba → éxito. Un 409 con otro código (`23503`, clave foránea) NO lo es.
 *   - `42501`: con sesión es la RLS o un trigger que rechaza la fila (definitivo). `mapSupabaseError` lo llama `auth` cuando el
 *     mensaje no dice «row-level security» (un trigger propio), y tratarlo así haría repetir para siempre una fila que nunca
 *     entrará: solo es `auth` con un 401 (sin sesión, rol `anon`).
 * Lo demás, por tipo: red, servidor y límite de peticiones se reintentan; sesión caducada renueva; permisos, no encontrado,
 * conflicto (clave foránea, plan archivado) y dato inválido son definitivos; lo desconocido, incierto.
 */
export function classifyFailure(failure: OutboxFailure): FailureClass {
  const sqlState = failure.cause?.code;
  const status = failure.cause?.status;
  if (
    sqlState === UNIQUE_VIOLATION ||
    ALREADY_DONE_CODES.has(failure.code) ||
    (sqlState === undefined && status === HTTP_CONFLICT)
  ) {
    return 'duplicate';
  }
  if (sqlState === INSUFFICIENT_PRIVILEGE) {
    return status === HTTP_UNAUTHORIZED ? 'auth' : 'permanent';
  }
  switch (failure.kind) {
    case 'network':
    case 'server':
    case 'rate_limited':
      return 'retry';
    case 'auth':
      return 'auth';
    case 'unknown':
      return 'uncertain';
    case 'forbidden':
    case 'not_found':
    case 'conflict':
    case 'validation':
      return 'permanent';
  }
}
