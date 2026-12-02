import {
  ERROR_CATALOG,
  errorMessageKey,
  type AppErrorCode,
  type ErrorKind,
  type ErrorMessageKey,
} from './catalog';

/** De qué parte del backend vino el fallo (solo para diagnosticar). */
export type ErrorSource = 'auth' | 'postgrest' | 'storage' | 'functions' | 'network' | 'unknown';

/**
 * Lo único que se conserva del error original: de dónde vino, su tipo y sus códigos. NUNCA el mensaje, `details` ni `hint`: el
 * de una restricción de la base de datos repite la fila entera (con el nombre de la persona), y los datos de salud no van en
 * logs ni en errores (CLAUDE.md, regla 4). Es lo que el logger y Sentry (T2.10) pueden recibir.
 */
export type AppErrorCause = {
  readonly source: ErrorSource;
  readonly name?: string | undefined;
  readonly code?: string | undefined;
  readonly status?: number | undefined;
};

/**
 * El error de la app (plan §3.6). Los repositorios traducen lo que lanza Supabase (PostgREST, Auth, Storage, Edge Functions)
 * a `AppError` con `mapSupabaseError`; la UI solo conoce `AppError` y claves de i18n. Es una excepción para las consultas de
 * TanStack Query; las acciones que devuelven «bien o fallo» llevan el `AppErrorCode` en su resultado.
 *
 * `message` es el código: aunque algo lo imprima sin querer, sale una palabra fija y nada del servidor.
 */
export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly kind: ErrorKind;
  /** `true` cuando repetir lo mismo puede salir bien (sin red, fallo del servidor): ofrecer «Reintentar». */
  readonly retryable: boolean;
  override readonly cause: AppErrorCause | undefined;

  constructor(code: AppErrorCode, cause?: AppErrorCause) {
    super(code);
    // Por si el compilador transforma las clases a funciones: sin esto `instanceof AppError` falla en una subclase de `Error`.
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'AppError';
    this.code = code;
    this.kind = ERROR_CATALOG[code].kind;
    this.retryable = ERROR_CATALOG[code].retryable;
    this.cause = cause;
  }

  /** La clave de i18n del texto que se enseña a la persona. */
  get userMessageKey(): ErrorMessageKey {
    return errorMessageKey(this.code);
  }
}

export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError;
}
