import { addLogSink, resetLogSinks, type LogRecord } from '@/core/logging';

import type { KeyStore } from '../encrypted-database';
import {
  LOCAL_DATA_INDEX_KEY,
  MAX_INDEXED_FILES,
  createLocalDataIndex,
  sweepLocalData,
  type LocalDataIndex,
  type LocalDataSweepDeps,
} from '../local-data';

function memoryKeys(initial: Record<string, string> = {}): KeyStore & {
  entries: Map<string, string>;
} {
  const entries = new Map(Object.entries(initial));
  return {
    entries,
    get: (name) => Promise.resolve(entries.get(name) ?? null),
    set: (name, value) => {
      entries.set(name, value);
      return Promise.resolve();
    },
    remove: (name) => {
      entries.delete(name);
      return Promise.resolve();
    },
  };
}

let records: LogRecord[] = [];
beforeEach(() => {
  records = [];
  addLogSink((record) => records.push(record));
});
afterEach(() => {
  resetLogSinks();
});

describe('el índice de ficheros de cuentas', () => {
  it('empieza vacío', async () => {
    expect(await createLocalDataIndex(memoryKeys()).list()).toEqual([]);
  });

  it('apunta los ficheros con su cuenta y su tipo, y los devuelve en orden', async () => {
    const index = createLocalDataIndex(memoryKeys());
    await index.add({ userId: 'cli-1', kind: 'outbox' });
    await index.add({ userId: 'cli-1', kind: 'cache' });
    await index.add({ userId: 'cli-2', kind: 'outbox' });
    expect(await index.list()).toEqual([
      { userId: 'cli-1', kind: 'outbox' },
      { userId: 'cli-1', kind: 'cache' },
      { userId: 'cli-2', kind: 'outbox' },
    ]);
  });

  it('apuntar dos veces el mismo fichero no lo duplica ni vuelve a escribir', async () => {
    const keys = memoryKeys();
    const set = jest.spyOn(keys, 'set');
    const index = createLocalDataIndex(keys);
    await index.add({ userId: 'cli-1', kind: 'cache' });
    await index.add({ userId: 'cli-1', kind: 'cache' });
    expect(await index.list()).toHaveLength(1);
    expect(set).toHaveBeenCalledTimes(1);
  });

  it('el mismo usuario con otro tipo de fichero es otro fichero', async () => {
    const index = createLocalDataIndex(memoryKeys());
    await index.add({ userId: 'cli-1', kind: 'cache' });
    await index.remove({ userId: 'cli-1', kind: 'outbox' });
    expect(await index.list()).toEqual([{ userId: 'cli-1', kind: 'cache' }]);
  });

  it('quita un fichero; quitar uno que no está no escribe nada', async () => {
    const keys = memoryKeys();
    const index = createLocalDataIndex(keys);
    await index.add({ userId: 'cli-1', kind: 'outbox' });
    await index.add({ userId: 'cli-2', kind: 'outbox' });
    const set = jest.spyOn(keys, 'set');
    await index.remove({ userId: 'cli-3', kind: 'outbox' });
    expect(set).not.toHaveBeenCalled();
    await index.remove({ userId: 'cli-1', kind: 'outbox' });
    expect(await index.list()).toEqual([{ userId: 'cli-2', kind: 'outbox' }]);
  });

  it('al quitar el último borra la entrada del almacén de claves', async () => {
    const keys = memoryKeys();
    const index = createLocalDataIndex(keys);
    await index.add({ userId: 'cli-1', kind: 'outbox' });
    expect(keys.entries.has(LOCAL_DATA_INDEX_KEY)).toBe(true);
    await index.remove({ userId: 'cli-1', kind: 'outbox' });
    expect(keys.entries.has(LOCAL_DATA_INDEX_KEY)).toBe(false);
  });

  it('lo guardado sobrevive a otro índice sobre las mismas claves (otro arranque de la app)', async () => {
    const keys = memoryKeys();
    await createLocalDataIndex(keys).add({ userId: 'cli-1', kind: 'cache' });
    expect(await createLocalDataIndex(keys).list()).toEqual([{ userId: 'cli-1', kind: 'cache' }]);
  });

  it('operaciones a la vez no se pisan: se hacen una detrás de otra', async () => {
    const index = createLocalDataIndex(memoryKeys());
    await Promise.all([
      index.add({ userId: 'a', kind: 'outbox' }),
      index.add({ userId: 'b', kind: 'outbox' }),
      index.add({ userId: 'c', kind: 'cache' }),
      index.remove({ userId: 'a', kind: 'outbox' }),
    ]);
    expect((await index.list()).map((file) => file.userId)).toEqual(['b', 'c']);
  });

  it('guarda solo los últimos MAX_INDEXED_FILES: los más antiguos se olvidan', async () => {
    const index = createLocalDataIndex(memoryKeys());
    for (let i = 0; i < MAX_INDEXED_FILES + 2; i += 1) {
      await index.add({ userId: `u${i}`, kind: 'cache' });
    }
    const listed = await index.list();
    expect(listed).toHaveLength(MAX_INDEXED_FILES);
    expect(listed[0]?.userId).toBe('u2');
    expect(listed.at(-1)?.userId).toBe(`u${MAX_INDEXED_FILES + 1}`);
  });

  it('un índice ilegible se empieza de nuevo y se avisa, sin lanzar', async () => {
    for (const raw of ['no es json', '{"a":1}', '["../otro"]', '["outbox:"]', '[1]']) {
      records = [];
      const index = createLocalDataIndex(memoryKeys({ [LOCAL_DATA_INDEX_KEY]: raw }));
      expect(await index.list()).toEqual([]);
      expect(records.find((r) => r.event === 'local_data.index_invalid')?.level).toBe('warn');
    }
  });

  it('con un índice ilegible, apuntar un fichero lo sustituye por uno válido', async () => {
    const keys = memoryKeys({ [LOCAL_DATA_INDEX_KEY]: 'no es json' });
    const index = createLocalDataIndex(keys);
    await index.add({ userId: 'cli-1', kind: 'outbox' });
    expect(JSON.parse(keys.entries.get(LOCAL_DATA_INDEX_KEY) ?? '')).toEqual(['outbox:cli-1']);
  });

  it('un fallo del almacén de claves se propaga a quien lo pide y no frena a las operaciones siguientes', async () => {
    const keys = memoryKeys();
    const index = createLocalDataIndex(keys);
    jest.spyOn(keys, 'get').mockRejectedValueOnce(new Error('Keystore no disponible'));
    await expect(index.add({ userId: 'cli-1', kind: 'outbox' })).rejects.toThrow(
      'Keystore no disponible',
    );
    await index.add({ userId: 'cli-2', kind: 'outbox' });
    expect(await index.list()).toEqual([{ userId: 'cli-2', kind: 'outbox' }]);
  });
});

describe('el barrido de ficheros huérfanos', () => {
  async function setup(
    files: { userId: string; kind: 'outbox' | 'cache' }[],
    overrides: Partial<LocalDataSweepDeps> = {},
  ) {
    const index = createLocalDataIndex(memoryKeys());
    for (const file of files) {
      await index.add(file);
    }
    const deleteCache = jest.fn<Promise<boolean>, [string]>(() => Promise.resolve(true));
    const deleteOutboxIfEmpty = jest.fn<Promise<boolean>, [string]>(() => Promise.resolve(true));
    const deps: LocalDataSweepDeps = { index, deleteCache, deleteOutboxIfEmpty, ...overrides };
    return { index, deleteCache, deleteOutboxIfEmpty, deps };
  }

  it('no hace nada si no hay nada apuntado', async () => {
    const { deps, deleteCache, deleteOutboxIfEmpty } = await setup([]);
    expect(await sweepLocalData(() => null, deps)).toEqual({ deleted: 0, kept: 0, failed: 0 });
    expect(deleteCache).not.toHaveBeenCalled();
    expect(deleteOutboxIfEmpty).not.toHaveBeenCalled();
  });

  it('borra la caché de las cuentas que ya no tienen sesión y la quita del índice', async () => {
    const { deps, index, deleteCache } = await setup([{ userId: 'viejo', kind: 'cache' }]);
    expect(await sweepLocalData(() => null, deps)).toEqual({ deleted: 1, kept: 0, failed: 0 });
    expect(deleteCache).toHaveBeenCalledWith('viejo');
    expect(await index.list()).toEqual([]);
  });

  it('nunca toca los ficheros de la cuenta con sesión, ni su caché ni su cola', async () => {
    const { deps, index, deleteCache, deleteOutboxIfEmpty } = await setup([
      { userId: 'actual', kind: 'cache' },
      { userId: 'actual', kind: 'outbox' },
      { userId: 'viejo', kind: 'cache' },
    ]);
    expect(await sweepLocalData(() => 'actual', deps)).toEqual({ deleted: 1, kept: 0, failed: 0 });
    expect(deleteCache).toHaveBeenCalledTimes(1);
    expect(deleteCache).toHaveBeenCalledWith('viejo');
    expect(deleteOutboxIfEmpty).not.toHaveBeenCalled();
    expect(await index.list()).toEqual([
      { userId: 'actual', kind: 'cache' },
      { userId: 'actual', kind: 'outbox' },
    ]);
  });

  it('una cola vacía de otra cuenta se borra y se quita del índice', async () => {
    const { deps, index, deleteOutboxIfEmpty } = await setup([{ userId: 'viejo', kind: 'outbox' }]);
    expect(await sweepLocalData(() => 'actual', deps)).toEqual({ deleted: 1, kept: 0, failed: 0 });
    expect(deleteOutboxIfEmpty).toHaveBeenCalledWith('viejo');
    expect(await index.list()).toEqual([]);
  });

  it('una cola con escrituras se CONSERVA y sigue en el índice: lo que guarda es de la persona', async () => {
    const { deps, index } = await setup([{ userId: 'viejo', kind: 'outbox' }], {
      deleteOutboxIfEmpty: jest.fn(() => Promise.resolve(false)),
    });
    expect(await sweepLocalData(() => null, deps)).toEqual({ deleted: 0, kept: 1, failed: 0 });
    expect(await index.list()).toEqual([{ userId: 'viejo', kind: 'outbox' }]);
    expect(records.find((r) => r.event === 'local_data.kept')?.fields).toEqual({ count: 1 });
  });

  it('una caché que alguien ya tiene abierta se conserva y sigue en el índice', async () => {
    const { deps, index } = await setup([{ userId: 'viejo', kind: 'cache' }], {
      deleteCache: jest.fn(() => Promise.resolve(false)),
    });
    expect(await sweepLocalData(() => null, deps)).toEqual({ deleted: 0, kept: 1, failed: 0 });
    expect(await index.list()).toEqual([{ userId: 'viejo', kind: 'cache' }]);
  });

  it('la cuenta con sesión se pregunta ANTES DE CADA fichero: quien inicia sesión mientras se barre no pierde los suyos', async () => {
    let current: string | null = null;
    const { deps, index, deleteCache } = await setup(
      [
        { userId: 'primero', kind: 'cache' },
        { userId: 'segundo', kind: 'cache' },
      ],
      {
        deleteCache: jest.fn((userId: string) => {
          // Mientras se borra el primero, «segundo» inicia sesión.
          current = 'segundo';
          return Promise.resolve(userId.length > 0);
        }),
      },
    );
    expect(await sweepLocalData(() => current, deps)).toEqual({ deleted: 1, kept: 0, failed: 0 });
    expect(deps.deleteCache).toHaveBeenCalledTimes(1);
    expect(deps.deleteCache).toHaveBeenCalledWith('primero');
    expect(deleteCache).not.toHaveBeenCalled();
    expect(await index.list()).toEqual([{ userId: 'segundo', kind: 'cache' }]);
  });

  it('un fichero que falla no impide barrer los demás: se cuenta, se registra sin la cuenta y sigue en el índice', async () => {
    const { deps, index } = await setup(
      [
        { userId: 'roto', kind: 'cache' },
        { userId: 'bien', kind: 'cache' },
      ],
      {
        deleteCache: jest.fn((userId: string) =>
          userId === 'roto'
            ? Promise.reject(new Error('disco lleno de roto'))
            : Promise.resolve(true),
        ),
      },
    );
    expect(await sweepLocalData(() => null, deps)).toEqual({ deleted: 1, kept: 0, failed: 1 });
    expect(await index.list()).toEqual([{ userId: 'roto', kind: 'cache' }]);
    const record = records.find((r) => r.event === 'local_data.sweep_failed');
    expect(record?.level).toBe('warn');
    expect(record?.fields).toMatchObject({ reason: 'cache' });
    expect(JSON.stringify(record)).not.toMatch(/roto/);
  });

  it('un índice que no se puede leer no lanza: cuenta un fallo y no borra nada', async () => {
    const keys = memoryKeys();
    jest.spyOn(keys, 'get').mockRejectedValue(new Error('Keystore no disponible'));
    const deleteCache = jest.fn<Promise<boolean>, [string]>(() => Promise.resolve(true));
    const result = await sweepLocalData(() => null, {
      index: createLocalDataIndex(keys),
      deleteCache,
      deleteOutboxIfEmpty: jest.fn(() => Promise.resolve(true)),
    });
    expect(result).toEqual({ deleted: 0, kept: 0, failed: 1 });
    expect(deleteCache).not.toHaveBeenCalled();
    expect(records.find((r) => r.event === 'local_data.sweep_failed')).toBeDefined();
  });

  it('si no se puede quitar del índice tras borrar, cuenta ese fichero como fallido (se reintentará)', async () => {
    const { deps } = await setup([{ userId: 'viejo', kind: 'cache' }]);
    const failing: LocalDataIndex = {
      list: deps.index.list,
      add: deps.index.add,
      remove: () => Promise.reject(new Error('Keystore no disponible')),
    };
    expect(await sweepLocalData(() => null, { ...deps, index: failing })).toEqual({
      deleted: 0,
      kept: 0,
      failed: 1,
    });
  });

  it('registra cuántos ficheros se borraron, sin la cuenta ni su contenido', async () => {
    const { deps } = await setup([
      { userId: 'a', kind: 'cache' },
      { userId: 'b', kind: 'cache' },
    ]);
    await sweepLocalData(() => null, deps);
    const record = records.find((r) => r.event === 'local_data.swept');
    expect(record?.fields).toEqual({ count: 2 });
  });

  it('sin nada que borrar ni conservar no registra nada', async () => {
    const { deps } = await setup([{ userId: 'actual', kind: 'cache' }]);
    await sweepLocalData(() => 'actual', deps);
    expect(records.filter((r) => r.event.startsWith('local_data.'))).toEqual([]);
  });
});
