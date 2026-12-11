import type { SqlDatabase } from './sql-database';

/**
 * El esquema de la base local de CADA usuario (ADR 0002, ADR 0009), por versiones: el paso `n` (empezando en 1) lleva la base de
 * la versión `n - 1` a la `n`, y la versión vive en `PRAGMA user_version`. Solo hacia delante, como las migraciones de Supabase:
 * un paso ya publicado no se edita, se añade otro. La caché de consultas (T6.7) NO añade su tabla aquí: vive en su propio fichero
 * (`DatabaseKind` `cache`, `query-cache-store.ts`) para que lo desechable no comparta base ni clave con la cola.
 *
 * `outbox` guarda las filas de `OutboxEntry` (dominio, T6.1). Los CHECK repiten lo que el dominio da por hecho para que una
 * fila imposible no llegue a existir: solo tres estados, intentos sin signo y `failed_at` si y solo si la fila es definitiva.
 * No es una tabla STRICT a propósito: lo que se lee se valida de todos modos con Zod (`outbox-row.ts`) y así esa validación
 * tiene qué atrapar.
 */
export const DATABASE_MIGRATIONS: readonly string[] = [
  `
  create table outbox (
    id text primary key not null,
    user_id text not null,
    entity text not null,
    entity_key text not null,
    op text not null,
    payload text not null,
    created_at integer not null,
    attempts integer not null default 0 check (attempts >= 0),
    next_attempt_at integer not null,
    status text not null check (status in ('pending', 'sending', 'failed')),
    last_error text,
    failed_at integer,
    check ((status = 'failed') = (failed_at is not null))
  );
  create index outbox_by_created on outbox (created_at, id);
  `,
];

function versionOf(rows: unknown[]): number {
  const row = rows[0];
  const value =
    typeof row === 'object' && row !== null && 'user_version' in row ? row.user_version : undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new Error('database: could not read the schema version');
  }
  return value;
}

/**
 * Lleva la base a la última versión del esquema y devuelve cuál es. Cada paso va en su transacción junto con la subida de
 * versión: si uno falla se deshace y la base se queda en la versión anterior. Una base de una versión MÁS NUEVA que la de esta
 * app (se bajó de versión) lanza: no se toca, porque no se sabe qué hay en ella.
 */
export async function migrateDatabase(
  db: SqlDatabase,
  migrations: readonly string[] = DATABASE_MIGRATIONS,
): Promise<number> {
  const current = versionOf(await db.all('PRAGMA user_version'));
  if (current > migrations.length) {
    throw new Error('database: the schema is newer than this version of the app');
  }
  for (let version = current + 1; version <= migrations.length; version += 1) {
    const step = migrations[version - 1] ?? '';
    await db.transaction(async () => {
      await db.exec(step);
      await db.exec(`PRAGMA user_version = ${version}`);
    });
  }
  return migrations.length;
}
