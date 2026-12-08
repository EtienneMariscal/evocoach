import { createNodeSqliteConnection } from '@/testing/node-sqlite';

import { wrapConnection, type SqlDatabase, type SqliteConnection } from '../sql-database';

async function newDatabase(): Promise<SqlDatabase> {
  const db = wrapConnection(createNodeSqliteConnection());
  await db.exec('create table t (id integer primary key, name text)');
  return db;
}

describe('wrapConnection', () => {
  it('escribe con parámetros y dice cuántas filas tocó', async () => {
    const db = await newDatabase();
    expect(await db.run('insert into t (name) values (?), (?)', ['a', 'b'])).toEqual({
      changes: 2,
    });
    expect(await db.run('update t set name = ? where name = ?', ['z', 'a'])).toEqual({
      changes: 1,
    });
    expect(await db.run('delete from t where name = ?', ['nada'])).toEqual({ changes: 0 });
  });

  it('los parámetros son opcionales y la lectura devuelve objetos columna → valor', async () => {
    const db = await newDatabase();
    await db.run('insert into t (name) values (?)', ['a']);
    await db.run("insert into t (name) values ('b')");
    expect(await db.all('select name from t order by id')).toEqual([{ name: 'a' }, { name: 'b' }]);
    expect(await db.all('select name from t where name = ?', ['b'])).toEqual([{ name: 'b' }]);
    expect(await db.all('select name from t where name = ?', ['c'])).toEqual([]);
  });

  it('no cambia el array de parámetros que recibe', async () => {
    const db = await newDatabase();
    const params = Object.freeze(['a']);
    await expect(db.run('insert into t (name) values (?)', params)).resolves.toEqual({
      changes: 1,
    });
    await expect(db.all('select name from t where name = ?', params)).resolves.toHaveLength(1);
  });

  it('una transacción que acaba bien confirma y devuelve lo que devuelve su trabajo', async () => {
    const db = await newDatabase();
    const result = await db.transaction(async () => {
      await db.run('insert into t (name) values (?)', ['a']);
      return 42;
    });
    expect(result).toBe(42);
    expect(await db.all('select name from t')).toEqual([{ name: 'a' }]);
  });

  it('una transacción que lanza lo deshace todo y propaga el error', async () => {
    const db = await newDatabase();
    await expect(
      db.transaction(async () => {
        await db.run('insert into t (name) values (?)', ['a']);
        throw new Error('se corta');
      }),
    ).rejects.toThrow('se corta');
    expect(await db.all('select name from t')).toEqual([]);
  });

  it('una transacción puede devolver undefined', async () => {
    const db = await newDatabase();
    await expect(db.transaction(() => Promise.resolve(undefined))).resolves.toBeUndefined();
  });

  it('los errores de SQL se propagan', async () => {
    const db = await newDatabase();
    await expect(db.exec('select * from no_existe')).rejects.toThrow(/no such table/);
  });

  it('close cierra la conexión', async () => {
    const db = await newDatabase();
    await db.close();
    await expect(db.all('select 1')).rejects.toThrow();
  });

  it('si la conexión termina la transacción sin ejecutar el trabajo, lanza en vez de dar un resultado inventado', async () => {
    const connection: SqliteConnection = {
      ...createNodeSqliteConnection(),
      withTransactionAsync: () => Promise.resolve(),
    };
    await expect(wrapConnection(connection).transaction(() => Promise.resolve(1))).rejects.toThrow(
      /without running/,
    );
  });
});
