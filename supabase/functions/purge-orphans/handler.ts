// Lógica de la Edge Function `purge-orphans` (T9.5, ADR 0085), SIN nada de Deno ni de Supabase: recibe sus dependencias, así que la prueba
// Jest (`__tests__/handler.test.ts`) la ejercita entera y el CI la ejecuta. `index.ts` solo las conecta.
//
// Pide a la base los archivos que se han quedado sin fila y los borra, de tanda en tanda, hasta que no sale ninguno. La lista es la prueba, no lo
// que diga cada borrado. Repetir es seguro: lo ya borrado no se vuelve a listar, y lo que falle hoy sale mañana.
import { sameSecret } from '../_shared/platform.ts';

export const SECRET_HEADER = 'x-purge-orphans-secret';
/** Archivos por tanda. */
export const BATCH_OBJECTS = 100;
/** Tope de tandas por llamada: si hay más, la pasada del día siguiente sigue por donde iba. */
export const MAX_ROUNDS = 10;

export interface StoredObject {
  bucket: string;
  name: string;
}

export interface PurgeOrphansDeps {
  /** El secreto compartido con el job (`PURGE_ORPHANS_SECRET`); sin él la función no hace nada. */
  secret: string | undefined;
  listOrphans(limit: number): Promise<StoredObject[]>;
  /** Borra esos archivos y dice cuántos borró de verdad. */
  removeObjects(bucket: string, names: string[]): Promise<number>;
  /** Solo códigos y cuentas: nunca el nombre de un archivo (lleva el id de la persona). */
  log(event: string, fields: { code?: string; count?: number }): void;
}

const HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } as const;

function reply(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

function byBucket(objects: StoredObject[]): Map<string, string[]> {
  const names = new Map<string, string[]>();
  for (const { bucket, name } of objects) {
    names.set(bucket, [...(names.get(bucket) ?? []), name]);
  }
  return names;
}

export function createPurgeOrphansHandler(
  deps: PurgeOrphansDeps,
): (req: Request) => Promise<Response> {
  return async (req) => {
    if (req.method !== 'POST') {
      return reply({ error: { code: 'validation' } }, 405);
    }
    if (deps.secret === undefined) {
      deps.log('purge_orphans.not_configured', { code: 'server' });
      return reply({ error: { code: 'server' } }, 500);
    }
    if (!sameSecret(req.headers.get(SECRET_HEADER) ?? '', deps.secret)) {
      return reply({ error: { code: 'auth' } }, 401);
    }

    let removed = 0;
    let step = 'purge_orphans.list_failed';
    try {
      for (let round = 0; round < MAX_ROUNDS; round += 1) {
        step = 'purge_orphans.list_failed';
        const orphans = await deps.listOrphans(BATCH_OBJECTS);
        if (orphans.length === 0) {
          break;
        }
        step = 'purge_orphans.remove_failed';
        const before = removed;
        for (const [bucket, names] of byBucket(orphans)) {
          removed += await deps.removeObjects(bucket, names);
        }
        if (removed === before) {
          throw new Error('nothing removed');
        }
      }
    } catch {
      // Sin el error: podría llevar el nombre de un archivo.
      deps.log(step, { code: 'server', count: removed });
      return reply({ error: { code: 'server' }, removed }, 500);
    }
    return reply({ removed }, 200);
  };
}
