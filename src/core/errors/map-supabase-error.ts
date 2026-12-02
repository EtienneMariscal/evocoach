import { AppError, type ErrorSource } from './app-error';
import { isAppErrorCode, type AppErrorCode } from './catalog';

/**
 * Lo único que se mira de un error: los de `supabase-js` (Auth, PostgREST, Storage, Edge Functions) lo cumplen de forma
 * estructural, sin importar la librería (este fichero es TypeScript puro, ADR 0018).
 */
type ErrorShape = {
  readonly name?: unknown;
  readonly code?: unknown;
  readonly message?: unknown;
  readonly status?: unknown;
  readonly statusCode?: unknown;
  readonly context?: unknown;
  readonly __isAuthError?: unknown;
};

// Los códigos de error de Supabase Auth. Un `Map` y no un objeto: un código como «constructor» no puede coincidir con algo
// heredado de `Object`.
const AUTH_CODES = new Map<string, AppErrorCode>([
  ['invalid_credentials', 'invalid_credentials'],
  ['email_not_confirmed', 'email_not_confirmed'],
  // El alta con un correo ya registrado y verificado NO se ofusca: el servidor responde con este error (comprobado en local).
  ['user_already_exists', 'email_exists'],
  ['email_exists', 'email_exists'],
  ['weak_password', 'weak_password'],
  ['same_password', 'same_password'],
  // Un código mal escrito y uno caducado dan el mismo error en el servidor, así que se tratan igual.
  ['otp_expired', 'invalid_code'],
  ['over_email_send_rate_limit', 'rate_limited'],
  ['over_request_rate_limit', 'rate_limited'],
  ['over_sms_send_rate_limit', 'rate_limited'],
  // La sesión que ya no vale (caducada, revocada, usuario borrado): hay que volver a iniciar sesión.
  ['session_expired', 'auth'],
  ['session_not_found', 'auth'],
  ['refresh_token_not_found', 'auth'],
  ['refresh_token_already_used', 'auth'],
  ['bad_jwt', 'auth'],
  ['no_authorization', 'auth'],
  ['user_not_found', 'auth'],
  ['validation_failed', 'validation'],
  ['bad_json', 'validation'],
  ['signup_disabled', 'forbidden'],
  ['user_banned', 'forbidden'],
  ['unexpected_failure', 'server'],
]);

// Errores que se reconocen por su nombre (la clase de `supabase-js`), cuando no traen un código propio.
const BY_NAME = new Map<string, AppErrorCode>([
  ['AuthRetryableFetchError', 'network'],
  ['AuthSessionMissingError', 'auth'],
  ['AuthInvalidTokenResponseError', 'auth'],
  ['AuthInvalidJwtError', 'auth'],
  ['AuthInvalidCredentialsError', 'invalid_credentials'],
  ['AuthWeakPasswordError', 'weak_password'],
  ['FunctionsFetchError', 'network'],
  ['FunctionsRelayError', 'server'],
  // Storage lo lanza cuando la petición ni siquiera llegó a tener respuesta.
  ['StorageUnknownError', 'network'],
]);

const SQLSTATE = /^[0-9A-Z]{5}$/;
const POSTGREST_CODE = /^PGRST\d{3}$/;
// Un token inocuo (nombre de clase o código): lo único de un error ajeno que se guarda en `cause`.
const TOKEN = /^[A-Za-z0-9_]{1,40}$/;
const RLS_MESSAGE = /row-level security/i;
// Un `fetch` que falla sin respuesta: React Native («Network request failed»), el navegador y Node.
const FETCH_FAILURE = /network request failed|failed to fetch|fetch failed|networkerror/i;

function token(value: unknown): string | undefined {
  return typeof value === 'string' && TOKEN.test(value) ? value : undefined;
}

function toStatus(value: unknown): number | undefined {
  const parsed = typeof value === 'string' && value !== '' ? Number(value) : value;
  return typeof parsed === 'number' && Number.isInteger(parsed) && parsed >= 0 && parsed <= 599
    ? parsed
    : undefined;
}

/** El estado HTTP: Auth y Storage lo traen en `status` (Storage también en `statusCode`); Edge Functions, en `context`. */
function httpStatus(shape: ErrorShape): number | undefined {
  const fromContext =
    typeof shape.context === 'object' && shape.context !== null
      ? (shape.context as { status?: unknown }).status
      : undefined;
  return toStatus(shape.status) ?? toStatus(shape.statusCode) ?? toStatus(fromContext);
}

function fromStatus(status: number): AppErrorCode | undefined {
  if (status === 0 || status === 408) {
    return 'network';
  }
  switch (status) {
    case 400:
    case 413:
    case 422:
      return 'validation';
    case 401:
      return 'auth';
    case 403:
      return 'forbidden';
    case 404:
      return 'not_found';
    case 409:
      return 'conflict';
    case 429:
      return 'rate_limited';
    default:
      return status >= 500 ? 'server' : undefined;
  }
}

/**
 * Un código SQLSTATE de PostgreSQL. `42501` es ambiguo: sin sesión (rol `anon`) dice «permission denied» y la sesión no
 * vale; con sesión, una política de RLS que rechaza dice «row-level security» y no hay permiso.
 */
function fromSqlState(code: string, message: string | undefined): AppErrorCode {
  if (code === '42501') {
    return message !== undefined && RLS_MESSAGE.test(message) ? 'forbidden' : 'auth';
  }
  if (code === '23505' || code === '23503') {
    return 'conflict';
  }
  switch (code.slice(0, 2)) {
    case '22': // dato fuera de rango o con formato malo
    case '23': // restricción (nulo, CHECK)
      return 'validation';
    case '55': // el objeto no está en el estado que hace falta
      return 'conflict';
    case '08': // conexión
    case '25': // transacción
    case '40': // interbloqueo o fallo de serialización
    case '42': // sintaxis o un objeto que no existe: esquema desalineado, un fallo nuestro
    case '53': // recursos
    case '54': // límite del programa
    case '57': // consulta cancelada (tiempo) o servidor parado
    case 'XX': // error interno
      return 'server';
    default:
      // `P0001` con un mensaje que no es de los nuestros, y lo que no se conoce.
      return 'unknown';
  }
}

/** Un código de PostgREST (`PGRST…`): el primer dígito del número es su grupo. */
function fromPostgrestCode(code: string): AppErrorCode {
  if (code === 'PGRST116') {
    return 'not_found'; // `.single()` sin ninguna fila
  }
  switch (code.charAt(5)) {
    case '0': // conexión con la base de datos
    case '2': // caché del esquema: relación, función o columna que no existe
      return 'server';
    case '1': // la petición está mal formada
      return 'validation';
    case '3': // JWT ausente, caducado o inválido
      return 'auth';
    default:
      return 'unknown';
  }
}

function classify(
  shape: ErrorShape,
  name: string | undefined,
  code: string | undefined,
  status: number | undefined,
): AppErrorCode {
  const message = typeof shape.message === 'string' ? shape.message : undefined;
  // Las RPC lanzan sus errores con un mensaje que ES el código estable (`raise exception 'forbidden'`). Solo se compara con
  // los códigos del catálogo; cualquier otro mensaje se ignora, jamás se enseña.
  if (isAppErrorCode(message)) {
    return message;
  }
  const authCode = code === undefined ? undefined : AUTH_CODES.get(code);
  if (authCode !== undefined) {
    return authCode;
  }
  const byName = name === undefined ? undefined : BY_NAME.get(name);
  if (byName !== undefined) {
    return byName;
  }
  // `postgrest-js` devuelve un código vacío cuando el `fetch` falló sin respuesta.
  if (shape.code === '') {
    return 'network';
  }
  if (code !== undefined && POSTGREST_CODE.test(code)) {
    return fromPostgrestCode(code);
  }
  if (code !== undefined && SQLSTATE.test(code)) {
    return fromSqlState(code, message);
  }
  const byStatus = status === undefined ? undefined : fromStatus(status);
  if (byStatus !== undefined) {
    return byStatus;
  }
  return message !== undefined && FETCH_FAILURE.test(message) ? 'network' : 'unknown';
}

function sourceOf(
  shape: ErrorShape,
  name: string | undefined,
  code: string | undefined,
  result: AppErrorCode,
): ErrorSource {
  if (
    shape.__isAuthError === true ||
    name?.startsWith('Auth') === true ||
    (code !== undefined && AUTH_CODES.has(code))
  ) {
    return 'auth';
  }
  if (name?.startsWith('Functions') === true) {
    return 'functions';
  }
  if (name?.startsWith('Storage') === true) {
    return 'storage';
  }
  if (
    shape.code === '' ||
    (code !== undefined && (POSTGREST_CODE.test(code) || SQLSTATE.test(code)))
  ) {
    return 'postgrest';
  }
  return result === 'network' ? 'network' : 'unknown';
}

/**
 * Traduce lo que lanza o devuelve Supabase (Auth, PostgREST, Storage, Edge Functions) o un `fetch` roto a un `AppError`. Orden:
 * un mensaje que es un código del catálogo (las RPC) → un código de Auth → el nombre de la clase → el código de PostgREST o
 * SQLSTATE → el estado HTTP → un fallo de `fetch`; lo demás es `unknown`.
 *
 * NUNCA conserva ni repite el mensaje, `details` ni `hint` del servidor (pueden llevar la fila entera, con datos de salud):
 * solo la clase del error, sus códigos y su estado, en `cause`. Si ya es un `AppError`, lo devuelve tal cual.
 */
export function mapSupabaseError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }
  if (typeof error !== 'object' || error === null) {
    return new AppError('unknown', { source: 'unknown' });
  }
  const shape = error as ErrorShape;
  const name = token(shape.name);
  const code = token(shape.code);
  const status = httpStatus(shape);
  const result = classify(shape, name, code, status);
  return new AppError(result, { source: sourceOf(shape, name, code, result), name, code, status });
}

/**
 * El `error` de un `{"ok": false, "error": …}` que devuelve una RPC (los fallos esperables, como un código de invitación
 * caducado): un código del catálogo, o `unknown` si no se conoce.
 */
export function mapResultError(value: unknown): AppError {
  return new AppError(isAppErrorCode(value) ? value : 'unknown', { source: 'postgrest' });
}

/**
 * Lo que la interfaz puede recibir de un fallo: un `AppError`, un código del catálogo (el de un resultado «bien o fallo») o
 * cualquier cosa que lance Supabase. Siempre devuelve un `AppError`.
 */
export function toAppError(value: unknown): AppError {
  return isAppErrorCode(value) ? new AppError(value) : mapSupabaseError(value);
}
