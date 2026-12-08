import { createNodeSqliteConnection } from '@/testing/node-sqlite';

import { DATABASE_MIGRATIONS, migrateDatabase } from '../database-schema';
import { wrapConnection, type SqlDatabase } from '../sql-database';

const newDatabase = (): SqlDatabase => wrapConnection(createNodeSqliteConnection());

const versionOf = async (db: SqlDatabase): Promise<unknown> =>
  (await db.all('pragma user_version'))[0];

const INSERT_ROW = `insert into outbox
  (id, user_id, entity, entity_key, op, payload, created_at, attempts, next_attempt_at, status, last_error, failed_at)
  values (?, 'u', 'weight', 'weight:1', 'upsert', '{}', 1, ?, 1, ?, null, ?)`;

describe('migrateDatabase', () => {
  it('crea el esquema en una base vacía y da la versión', async () => {
    const db = newDatabase();
    expect(await migrateDatabase(db)).toBe(DATABASE_MIGRATIONS.length);
    expect(await versionOf(db)).toEqual({ user_version: DATABASE_MIGRATIONS.length });
    expect(await db.all("select name from sqlite_master where name = 'outbox'")).toHaveLength(1);
  });

  it('es idempotente: volver a migrar no toca nada ni borra filas', async () => {
    const db = newDatabase();
    await migrateDatabase(db);
    await db.run(INSERT_ROW, ['a', 0, 'pending', null]);
    await migrateDatabase(db);
    expect(await db.all('select id from outbox')).toEqual([{ id: 'a' }]);
  });

  it('aplica solo los pasos que faltan, en orden', async () => {
    const db = newDatabase();
    const steps = ['create table a (x integer)', 'create table b (x integer)'];
    await migrateDatabase(db, steps.slice(0, 1));
    expect(await versionOf(db)).toEqual({ user_version: 1 });
    expect(await migrateDatabase(db, steps)).toBe(2);
    expect(await versionOf(db)).toEqual({ user_version: 2 });
    const tables = await db.all(
      "select name from sqlite_master where type = 'table' order by name",
    );
    expect(tables).toEqual([{ name: 'a' }, { name: 'b' }]);
  });

  it('un paso que falla se deshace entero y deja la versión anterior', async () => {
    const db = newDatabase();
    const steps = ['create table a (x integer)', 'create table b (x integer); select * from nope'];
    await expect(migrateDatabase(db, steps)).rejects.toThrow();
    expect(await versionOf(db)).toEqual({ user_version: 1 });
    const tables = await db.all("select name from sqlite_master where type = 'table'");
    expect(tables).toEqual([{ name: 'a' }]);
  });

  it('si no se puede leer la versión, lanza y no toca nada', async () => {
    const real = newDatabase();
    for (const rows of [
      [],
      [{ user_version: 'x' }],
      [{ user_version: -1 }],
      [{ user_version: 1.5 }],
    ]) {
      const db: SqlDatabase = { ...real, all: () => Promise.resolve(rows) };
      await expect(migrateDatabase(db)).rejects.toThrow(/schema version/);
    }
    expect(await real.all("select name from sqlite_master where name = 'outbox'")).toEqual([]);
  });

  it('una base de una versión más nueva que la de la app no se toca', async () => {
    const db = newDatabase();
    await db.exec('create table futuro (x integer); pragma user_version = 99');
    await expect(migrateDatabase(db)).rejects.toThrow(/newer/);
    expect(await versionOf(db)).toEqual({ user_version: 99 });
    expect(await db.all("select name from sqlite_master where name = 'outbox'")).toEqual([]);
  });
});

describe('el esquema de la outbox', () => {
  async function migrated(): Promise<SqlDatabase> {
    const db = newDatabase();
    await migrateDatabase(db);
    return db;
  }

  it('acepta una pendiente, una enviándose y una definitiva con su fecha', async () => {
    const db = await migrated();
    await db.run(INSERT_ROW, ['a', 0, 'pending', null]);
    await db.run(INSERT_ROW, ['b', 2, 'sending', null]);
    await db.run(INSERT_ROW, ['c', 3, 'failed', 5]);
    expect(await db.all('select id from outbox order by id')).toHaveLength(3);
  });

  it('tiene un índice por orden de creación (la lista sale ordenada)', async () => {
    const db = await migrated();
    expect(
      await db.all(
        "select name from sqlite_master where type = 'index' and name = 'outbox_by_created'",
      ),
    ).toHaveLength(1);
  });

  it('rechaza un estado que no existe', async () => {
    const db = await migrated();
    await expect(db.run(INSERT_ROW, ['a', 0, 'hecha', null])).rejects.toThrow(/constraint/i);
  });

  it('rechaza intentos negativos', async () => {
    const db = await migrated();
    await expect(db.run(INSERT_ROW, ['a', -1, 'pending', null])).rejects.toThrow(/constraint/i);
  });

  it('exige la fecha de fallo si y solo si la fila es definitiva', async () => {
    const db = await migrated();
    await expect(db.run(INSERT_ROW, ['a', 1, 'failed', null])).rejects.toThrow(/constraint/i);
    await expect(db.run(INSERT_ROW, ['b', 1, 'pending', 5])).rejects.toThrow(/constraint/i);
  });

  it('el id es único', async () => {
    const db = await migrated();
    await db.run(INSERT_ROW, ['a', 0, 'pending', null]);
    await expect(db.run(INSERT_ROW, ['a', 0, 'pending', null])).rejects.toThrow(/constraint/i);
  });
});
