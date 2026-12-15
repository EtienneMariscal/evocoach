import type { QueryCacheNotifyEvent, QueryClient } from '@tanstack/react-query';
import { z } from 'zod';

import { logger } from '@/core/logging';

/**
 * La caché de consultas en disco (T6.7, ADR 0002 «Actualización (T6.7)»). TypeScript puro: no sabe dónde se guarda (`QueryCacheStore`,
 * en la app una base SQLite cifrada por usuario) ni qué hora es (se le pasa), y se prueba en Jest sin nada nativo.
 *
 * Qué hace falta para que una app que arranca SIN RED enseñe lo último que vio («Hoy» desde el disco):
 *   - GUARDAR: un volcado de las consultas con datos, de ESA cuenta, cada vez que cambian (como mucho una vez por segundo y al irse
 *     la app a segundo plano). Es un solo texto JSON, con tope de tamaño: lo más reciente primero, y lo que no cabe se descarta.
 *   - RESTAURAR: al arrancar, antes de pintar nada, vuelve a poner esas consultas en la caché con SU hora de lectura (`updatedAt`) y
 *     las marca como invalidadas: en cuanto una pantalla las abre se vuelven a pedir (aunque su `staleTime` sea infinito, como el
 *     del estado del alta) y, mientras llega la respuesta o si no hay red, la pantalla enseña lo guardado. Nunca pisa un dato más
 *     reciente que el guardado.
 *   - DESCARTAR: un volcado de otra cuenta, de otra versión de la app o del formato (`buster`), ilegible, o una consulta más vieja
 *     que `QUERY_CACHE_MAX_AGE_MS`. Descartar nunca es un error: la app lee del servidor como siempre.
 *
 * Se guarda `{ key, data, updatedAt }` y se restaura con `setQueryData(key, data, { updatedAt })`, no el estado interno de TanStack
 * Query (`dehydrate`/`hydrate`): así subir la librería de versión no invalida lo guardado ni hay que fiarse de su forma.
 * Una consulta con `meta: { persist: false }` no se guarda nunca (`isPersistable`).
 * Lo que se guarda es lo que devolvieron los repositorios y debe sobrevivir a `JSON.stringify` (texto, números, listas y objetos:
 * nada de `Date`, `Map` ni `undefined` con significado). Puede ser un dato de salud: solo se escribe en la base cifrada
 * del usuario y nunca se registra su contenido (el `logger` solo recibe cuántas consultas).
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Súbelo cuando cambie la FORMA de lo que devuelve un repositorio o la de una clave de consulta: lo guardado con la forma vieja se
 * descarta en vez de pintarse mal. Además la versión de la app entra en el `buster`, así que cada actualización parte de cero.
 */
export const QUERY_CACHE_VERSION = 1;
/**
 * Lo más viejo que se restaura: pasado esto el plan, los registros o el rol podrían ser de otra época y es mejor esperar a leer del
 * servidor. También es el `gcTime` del cliente (`createQueryClient`): una consulta que nadie mira no se borra de la memoria (y con
 * ella, del siguiente volcado) antes de que caduque. Debe caber en un `setTimeout` (24,8 días).
 */
export const QUERY_CACHE_MAX_AGE_MS = 14 * DAY_MS;
/** El tope del volcado, en caracteres (≈ 2 MB, plan §8.1): lo más antiguo es lo primero que se descarta. */
export const QUERY_CACHE_MAX_CHARS = 2_000_000;
/** Cada cuánto como mucho se escribe (plan §3.4): una ráfaga de cambios es UNA escritura. */
export const QUERY_CACHE_SAVE_INTERVAL_MS = 1000;

const FORMAT_VERSION = 1;

/** Dónde se guarda el volcado (la caché de la cuenta en curso). La implementa `core/offline` sobre SQLite. */
export type QueryCacheStore = {
  load(): Promise<string | null>;
  save(payload: string): Promise<void>;
};

/** De quién es el volcado y con qué versión se hizo. */
export type QueryCacheScope = {
  readonly userId: string;
  readonly buster: string;
};

/** Lo que identifica la versión de lo guardado: la de la app y la de las formas de datos (`QUERY_CACHE_VERSION`). */
export function queryCacheBuster(appVersion: string): string {
  return `${appVersion}/${String(QUERY_CACHE_VERSION)}`;
}

const entrySchema = z.object({
  key: z.array(z.unknown()),
  data: z.unknown(),
  updatedAt: z.number().int().nonnegative(),
});

// Las consultas se leen sueltas (`entrySchema`) para que una mala no tire el resto.
const envelopeSchema = z.object({
  v: z.literal(FORMAT_VERSION),
  userId: z.string(),
  buster: z.string(),
  savedAt: z.number(),
  queries: z.array(z.unknown()),
});

/** `queryKey[1]` es la cuenta en TODAS las claves de la app (`userQueryKeys`, ADR 0023). */
function belongsTo(queryKey: readonly unknown[], userId: string): boolean {
  return queryKey[1] === userId;
}

/**
 * Una consulta con `meta: { persist: false }` solo vive en memoria: no entra en el volcado. Es para lo que no debe quedarse en el
 * disco aunque sea el cifrado de la cuenta (una URL firmada de una foto de salud, que es una credencial al portador) o para lo que
 * no sirve sin red (la lista de fotos: sin la foto, un listado viejo solo enseñaría huecos). Cualquier otro valor, o ninguna marca,
 * se guarda como siempre.
 */
function isPersistable(meta: Readonly<Record<string, unknown>> | undefined): boolean {
  return meta?.['persist'] !== false;
}

export type SerializedQueryCache = {
  readonly payload: string;
  /** Cuántas consultas entraron en el volcado. */
  readonly saved: number;
  /** Cuántas se dejaron fuera por el tope de tamaño o porque no se pudieron serializar. */
  readonly dropped: number;
};

/**
 * El volcado de las consultas de `scope.userId` que tienen datos (las que aún no han cargado nada o son de otra cuenta no se
 * guardan). Lo más reciente primero y hasta `maxChars`: una consulta que ya no cabe se descarta, y se sigue con las más
 * pequeñas que vienen detrás.
 */
export function serializeQueryCache(
  client: QueryClient,
  scope: QueryCacheScope,
  now: number,
  maxChars: number = QUERY_CACHE_MAX_CHARS,
): SerializedQueryCache {
  const header = JSON.stringify({
    v: FORMAT_VERSION,
    userId: scope.userId,
    buster: scope.buster,
    savedAt: now,
  }).slice(0, -1);
  const queries = client
    .getQueryCache()
    .getAll()
    .filter(
      // Con datos, aunque la última lectura fallara (`status` `error`): sigue valiendo lo último que se leyó bien, y quitarlo del
      // volcado por un fallo pasajero dejaría la app sin nada la próxima vez que arranque sin red. Y sin la marca `persist: false`
      // (`isPersistable`).
      (query) =>
        query.state.data !== undefined &&
        belongsTo(query.queryKey, scope.userId) &&
        isPersistable(query.meta),
    )
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt);

  // `header` + `,"queries":[` + `]}`
  let size = header.length + ',"queries":['.length + ']}'.length;
  const parts: string[] = [];
  let dropped = 0;
  for (const query of queries) {
    let part: string;
    try {
      part = JSON.stringify({
        key: query.queryKey,
        data: query.state.data,
        updatedAt: query.state.dataUpdatedAt,
      });
    } catch {
      // Un dato que no es JSON (ciclos, `BigInt`): no debería salir de un repositorio. Solo se pierde esa consulta.
      dropped += 1;
      continue;
    }
    const added = part.length + (parts.length === 0 ? 0 : 1);
    if (size + added > maxChars) {
      dropped += 1;
      continue;
    }
    parts.push(part);
    size += added;
  }
  return {
    payload: `${header},"queries":[${parts.join(',')}]}`,
    saved: parts.length,
    dropped,
  };
}

export type RestoreOutcome =
  | { readonly kind: 'restored'; readonly restored: number; readonly skipped: number }
  | {
      readonly kind: 'discarded';
      readonly reason: 'missing' | 'invalid' | 'other_user' | 'buster';
    };

/** Lo que devuelve `loadQueryCache`: lo de `restoreQueryCache` o que la cuenta se fue antes de restaurar (no se restauró nada). */
export type LoadOutcome =
  RestoreOutcome | { readonly kind: 'discarded'; readonly reason: 'cancelled' };

/**
 * Vuelve a poner en la caché lo guardado en `payload` (`null` si no había nada). No toca una consulta que ya tenga datos igual de
 * recientes o más (una lectura que llegó antes que la restauración manda), y se salta las más viejas que `maxAgeMs`, las que no
 * cumplen el formato y las que no son de esta cuenta.
 */
export function restoreQueryCache(
  client: QueryClient,
  payload: string | null,
  scope: QueryCacheScope,
  now: number,
  maxAgeMs: number = QUERY_CACHE_MAX_AGE_MS,
): RestoreOutcome {
  if (payload === null) {
    return { kind: 'discarded', reason: 'missing' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    return { kind: 'discarded', reason: 'invalid' };
  }
  const envelope = envelopeSchema.safeParse(parsed);
  if (!envelope.success) {
    return { kind: 'discarded', reason: 'invalid' };
  }
  if (envelope.data.userId !== scope.userId) {
    return { kind: 'discarded', reason: 'other_user' };
  }
  if (envelope.data.buster !== scope.buster) {
    return { kind: 'discarded', reason: 'buster' };
  }

  let restored = 0;
  let skipped = 0;
  for (const raw of envelope.data.queries) {
    const entry = entrySchema.safeParse(raw);
    // `data` es obligatorio (Zod exige la clave aunque sea `z.unknown()`) y `JSON.parse` no da `undefined`: no hay «sin dato» que filtrar.
    if (
      !entry.success ||
      !belongsTo(entry.data.key, scope.userId) ||
      now - entry.data.updatedAt > maxAgeMs
    ) {
      skipped += 1;
      continue;
    }
    const existing = client.getQueryState(entry.data.key);
    if (existing !== undefined && existing.dataUpdatedAt >= entry.data.updatedAt) {
      skipped += 1;
      continue;
    }
    client.setQueryData(entry.data.key, entry.data.data, { updatedAt: entry.data.updatedAt });
    // Con `staleTime` infinito (el rol, que no cambia) un dato restaurado no se volvería a pedir nunca: se marca para revalidarlo.
    client.getQueryCache().find({ queryKey: entry.data.key, exact: true })?.invalidate();
    restored += 1;
  }
  return { kind: 'restored', restored, skipped };
}

export type LoadQueryCacheOptions = {
  readonly now?: (() => number) | undefined;
  /**
   * Se pregunta DESPUÉS de leer el almacén y antes de restaurar: si la cuenta se fue mientras tanto (cerró sesión, cambió), lo leído
   * no se vuelca en la memoria. Si no, los datos de salud de la cuenta anterior quedarían en ella para la siguiente persona.
   */
  readonly isCancelled?: (() => boolean) | undefined;
};

/**
 * Lee el almacén y restaura. Un almacén que falla no es un error de la app: se registra y se sigue sin caché. Nunca lanza.
 */
export async function loadQueryCache(
  client: QueryClient,
  store: QueryCacheStore,
  scope: QueryCacheScope,
  options: LoadQueryCacheOptions = {},
): Promise<LoadOutcome> {
  const now = options.now ?? ((): number => Date.now());
  let payload: string | null;
  try {
    payload = await store.load();
  } catch (error) {
    logger.warn('query_cache.load_failed', error);
    return { kind: 'discarded', reason: 'invalid' };
  }
  if (options.isCancelled?.() === true) {
    return { kind: 'discarded', reason: 'cancelled' };
  }
  const outcome = restoreQueryCache(client, payload, scope, now());
  if (outcome.kind === 'restored') {
    logger.debug('query_cache.restored', { count: outcome.restored });
  } else if (outcome.reason !== 'missing') {
    logger.info('query_cache.discarded', { reason: outcome.reason });
  }
  return outcome;
}

/**
 * Un cambio de una consulta de esta cuenta que la deja con otros DATOS (una lectura, o `setQueryData`, que también es `success`) o
 * la quita; abrir una pantalla, reintentar, invalidar o revertir una lectura cancelada no cambian lo guardado, y las consultas de
 * otra cuenta no se guardan nunca.
 */
function changesCachedData(event: QueryCacheNotifyEvent, userId: string): boolean {
  if (event.type !== 'removed' && event.type !== 'updated') {
    return false;
  }
  return (
    belongsTo(event.query.queryKey, userId) &&
    (event.type === 'removed' || event.action.type === 'success')
  );
}

export type QueryCachePersistence = {
  /** Escribe ya lo pendiente (la app se va a segundo plano). Resuelve cuando acaba la escritura en curso; nunca lanza. */
  flush(): Promise<void>;
  /** Deja de escuchar y abandona lo pendiente (se va la cuenta). Resuelve cuando acaba la escritura que ya estuviera en curso. */
  stop(): Promise<void>;
};

export type QueryCachePersistenceOptions = {
  readonly intervalMs?: number | undefined;
  readonly maxChars?: number | undefined;
  readonly now?: (() => number) | undefined;
};

/**
 * Guarda la caché de `scope.userId` en `store` cada vez que cambian sus datos, como mucho una vez por `intervalMs` (la ráfaga se
 * junta en una escritura al final del intervalo). Las escrituras no se solapan: una tras otra, y un fallo (disco lleno, base
 * cerrada) se registra y no para a las siguientes. Se llama DESPUÉS de restaurar: antes, un cambio guardaría una caché a medias
 * encima del volcado que aún no se ha leído. Programa ya una primera escritura (ver abajo).
 */
export function startQueryCachePersistence(
  client: QueryClient,
  store: QueryCacheStore,
  scope: QueryCacheScope,
  options: QueryCachePersistenceOptions = {},
): QueryCachePersistence {
  const intervalMs = options.intervalMs ?? QUERY_CACHE_SAVE_INTERVAL_MS;
  const maxChars = options.maxChars ?? QUERY_CACHE_MAX_CHARS;
  const now = options.now ?? ((): number => Date.now());

  let dirty = false;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let writing: Promise<void> = Promise.resolve();

  async function write(): Promise<void> {
    if (stopped) {
      // `stop()` llegó mientras esta escritura esperaba a la anterior: la cuenta se va y su base ya se está cerrando.
      return;
    }
    try {
      const { payload, dropped } = serializeQueryCache(client, scope, now(), maxChars);
      if (dropped > 0) {
        logger.info('query_cache.truncated', { count: dropped });
      }
      await store.save(payload);
    } catch (error) {
      logger.warn('query_cache.save_failed', error);
    }
  }

  function writeIfDirty(): void {
    timer = null;
    // Tras `stop()` `dirty` ya no vuelve a ser cierto (nadie escucha), así que no hace falta mirar `stopped` aquí.
    if (!dirty) {
      return;
    }
    dirty = false;
    writing = writing.then(write);
  }

  // Una primera escritura aunque nada cambie: lo que se leyó del servidor MIENTRAS se restauraba (la restauración puede tardar y
  // la app pintar antes) no estaba en el disco, y lo que se descartó por viejo o por otra versión debe salir de él.
  dirty = true;
  timer = setTimeout(writeIfDirty, intervalMs);

  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (stopped || !changesCachedData(event, scope.userId)) {
      return;
    }
    dirty = true;
    timer ??= setTimeout(writeIfDirty, intervalMs);
  });

  return {
    flush: () => {
      if (timer !== null) {
        clearTimeout(timer);
      }
      writeIfDirty();
      return writing;
    },
    stop: () => {
      stopped = true;
      dirty = false;
      unsubscribe();
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      return writing;
    },
  };
}
