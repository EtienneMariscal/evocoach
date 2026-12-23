// Lógica de la Edge Function `delete-account` (T9.4, ADR 0084), SIN nada de Deno ni de Supabase: recibe sus dependencias, así que la prueba
// Jest (`__tests__/handler.test.ts`) la ejercita entera y el CI la ejecuta. `index.ts` solo las conecta.
//
// Cada llamada reclama unas cuantas cuentas cuyo plazo venció y las borra una a una, en este orden: primero sus archivos de Storage (que no
// caen solos) y, solo cuando no queda ninguno, el usuario de Auth, del que cuelga todo lo demás. Una que falla no frena a las siguientes y no se
// anota: su reclamo vence y la próxima pasada la repite desde el principio. Repetir es seguro: lo ya borrado no se vuelve a listar.
import { sameSecret } from '../_shared/platform.ts';

export const SECRET_HEADER = 'x-delete-account-secret';
export const CLAIM_ACCOUNTS = 10;
/** Archivos que se listan de cada vez. */
export const LIST_OBJECTS = 500;
/** Archivos por petición de borrado a Storage. */
export const REMOVE_OBJECTS = 100;
/** Tope de vueltas por cuenta y llamada: con más archivos, la próxima pasada sigue por donde iba. */
export const MAX_ROUNDS = 20;

export interface StoredObject {
  bucket: string;
  name: string;
}

export interface DeleteAccountDeps {
  /** El secreto compartido con el job (`DELETE_ACCOUNT_SECRET`); sin él la función no hace nada. */
  secret: string | undefined;
  claimAccounts(limit: number): Promise<string[]>;
  listObjects(userId: string, limit: number): Promise<StoredObject[]>;
  /** Borra esos archivos y dice cuántos borró de verdad. */
  removeObjects(bucket: string, names: string[]): Promise<number>;
  deleteUser(userId: string): Promise<void>;
  /** Solo códigos y cuentas: nunca un id de persona ni el nombre de un archivo (lleva el id). */
  log(event: string, fields: { code?: string; count?: number }): void;
}

const HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } as const;

function reply(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}

async function removeAll(deps: DeleteAccountDeps, objects: StoredObject[]): Promise<number> {
  const names = new Map<string, string[]>();
  for (const { bucket, name } of objects) {
    names.set(bucket, [...(names.get(bucket) ?? []), name]);
  }
  let removed = 0;
  for (const [bucket, all] of names) {
    for (let start = 0; start < all.length; start += REMOVE_OBJECTS) {
      removed += await deps.removeObjects(bucket, all.slice(start, start + REMOVE_OBJECTS));
    }
  }
  return removed;
}

/** Vuelve a listar hasta que no queda nada: la lista es la prueba, no lo que diga cada borrado. */
async function emptyStorage(deps: DeleteAccountDeps, userId: string): Promise<void> {
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const objects = await deps.listObjects(userId, LIST_OBJECTS);
    if (objects.length === 0) {
      return;
    }
    if ((await removeAll(deps, objects)) === 0) {
      break;
    }
  }
  throw new Error('storage not empty');
}

export function createDeleteAccountHandler(
  deps: DeleteAccountDeps,
): (req: Request) => Promise<Response> {
  return async (req) => {
    if (req.method !== 'POST') {
      return reply({ error: { code: 'validation' } }, 405);
    }
    if (deps.secret === undefined) {
      deps.log('delete_account.not_configured', { code: 'server' });
      return reply({ error: { code: 'server' } }, 500);
    }
    if (!sameSecret(req.headers.get(SECRET_HEADER) ?? '', deps.secret)) {
      return reply({ error: { code: 'auth' } }, 401);
    }

    let accounts: string[];
    try {
      accounts = await deps.claimAccounts(CLAIM_ACCOUNTS);
    } catch {
      deps.log('delete_account.claim_failed', { code: 'server' });
      return reply({ error: { code: 'server' } }, 500);
    }
    let deleted = 0;
    let failed = 0;
    for (const userId of accounts) {
      let step = 'delete_account.storage_failed';
      try {
        await emptyStorage(deps, userId);
        step = 'delete_account.user_failed';
        await deps.deleteUser(userId);
        deleted += 1;
      } catch {
        // Sin el error: podría llevar el id de la persona o el nombre de un archivo.
        deps.log(step, { code: 'server' });
        failed += 1;
      }
    }
    return reply({ deleted, failed }, failed === 0 ? 200 : 500);
  };
}
