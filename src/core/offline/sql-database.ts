/** Un valor que se puede enviar a SQLite como parámetro o leer de una columna de la outbox. */
export type SqlValue = string | number | null;

/**
 * Lo único que la outbox pide a la base de datos. Una interfaz mínima, y no `expo-sqlite` directamente, para que el
 * repositorio y el esquema se prueben en Jest con SQLite de verdad (`node:sqlite`): Jest no ejecuta código nativo.
 *
 * Las filas llegan como `unknown`: quien las lee las valida (Zod en todos los bordes). Una sola conexión: quien use esta
 * interfaz serializa sus operaciones (`createOutboxRepository` lo hace), porque una transacción abierta en la conexión
 * también envolvería a cualquier consulta que otro lanzara a la vez.
 */
export type SqlDatabase = {
  /** Ejecuta una o varias sentencias sin parámetros (esquema, `PRAGMA`). */
  exec(sql: string): Promise<void>;
  /** Una sentencia de escritura: da cuántas filas tocó. */
  run(sql: string, params?: readonly SqlValue[]): Promise<{ changes: number }>;
  /** Una consulta: todas las filas, como objetos de columna → valor. */
  all(sql: string, params?: readonly SqlValue[]): Promise<unknown[]>;
  /** Todo o nada: si `work` lanza, se deshace lo que hizo. Devuelve lo que devuelva `work`. */
  transaction<Result>(work: () => Promise<Result>): Promise<Result>;
  close(): Promise<void>;
};

/**
 * Lo que se usa de una conexión de `expo-sqlite` (`SQLiteDatabase`): el módulo real lo cumple tal cual y en las pruebas lo
 * cumple una sobre `node:sqlite` (`src/testing/node-sqlite.ts`). No se usan las transacciones exclusivas de `expo-sqlite`:
 * abren OTRA conexión, a la que habría que volver a darle la clave del cifrado (ADR 0009).
 */
export type SqliteConnection = {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, params: SqlValue[]): Promise<{ changes: number }>;
  getAllAsync<Row>(source: string, params: SqlValue[]): Promise<Row[]>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
  closeAsync(): Promise<void>;
};

/** Adapta una conexión de `expo-sqlite` a `SqlDatabase`. */
export function wrapConnection(connection: SqliteConnection): SqlDatabase {
  return {
    exec: (sql) => connection.execAsync(sql),
    run: async (sql, params = []) => {
      const result = await connection.runAsync(sql, [...params]);
      return { changes: result.changes };
    },
    all: (sql, params = []) => connection.getAllAsync<unknown>(sql, [...params]),
    transaction: async <Result>(work: () => Promise<Result>): Promise<Result> => {
      const holder: { outcome: { value: Result } | null } = { outcome: null };
      await connection.withTransactionAsync(async () => {
        holder.outcome = { value: await work() };
      });
      if (holder.outcome === null) {
        // `withTransactionAsync` solo acaba bien si `work` acabó bien: esto no debería pasar.
        throw new Error('sql: the transaction ended without running its work');
      }
      return holder.outcome.value;
    },
    close: () => connection.closeAsync(),
  };
}
