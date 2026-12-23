import {
  BATCH_OBJECTS,
  createPurgeOrphansHandler,
  MAX_ROUNDS,
  SECRET_HEADER,
  type PurgeOrphansDeps,
  type StoredObject,
} from '../handler';

// Un secreto inventado, sin forma de clave y de poca entropía a propósito: el escáner de secretos del CI marca las dos cosas.
const SECRET = 'prueba-prueba-prueba';

const photos = (count: number): StoredObject[] =>
  Array.from({ length: count }, (_, index) => ({
    bucket: 'progress-photos',
    name: `ana/${index}.jpg`,
  }));

/** Un Storage de mentira: lo que se borra deja de salir en la lista. */
function setUp(files: StoredObject[] = [], overrides: Partial<PurgeOrphansDeps> = {}) {
  let stored = files;
  const mocks = {
    listOrphans: jest.fn(async (limit: number) => stored.slice(0, limit)),
    removeObjects: jest.fn(async (bucket: string, names: string[]) => {
      const before = stored.length;
      stored = stored.filter((object) => object.bucket !== bucket || !names.includes(object.name));
      return before - stored.length;
    }),
    log: jest.fn(),
  };
  const deps: PurgeOrphansDeps = { secret: SECRET, ...mocks, ...overrides };
  return { deps, mocks, left: () => stored };
}

async function call(
  deps: PurgeOrphansDeps,
  { method = 'POST', secret = SECRET }: { method?: string; secret?: string | null } = {},
) {
  const response = await createPurgeOrphansHandler(deps)(
    new Request('http://localhost/functions/v1/purge-orphans', {
      method,
      headers: secret === null ? {} : { [SECRET_HEADER]: secret },
    }),
  );
  return { status: response.status, body: (await response.json()) as unknown };
}

describe('purge-orphans', () => {
  it.each([
    ['otro método', { method: 'GET' }, SECRET, 405, 'validation'],
    ['sin el secreto', { secret: null }, SECRET, 401, 'auth'],
    ['con otro secreto', { secret: 'otro' }, SECRET, 401, 'auth'],
    ['con la función sin configurar', { secret: '' }, undefined, 500, 'server'],
  ] as const)('%s no lista ni borra nada', async (_name, options, secret, status, code) => {
    const { deps, mocks } = setUp(photos(1), { secret });

    await expect(call(deps, options)).resolves.toEqual({ status, body: { error: { code } } });
    expect(mocks.listOrphans).not.toHaveBeenCalled();
    expect(mocks.removeObjects).not.toHaveBeenCalled();
  });

  it('sin huérfanos no llama a Storage', async () => {
    const { deps, mocks } = setUp();

    await expect(call(deps)).resolves.toEqual({ status: 200, body: { removed: 0 } });
    expect(mocks.listOrphans).toHaveBeenCalledTimes(1);
    expect(mocks.removeObjects).not.toHaveBeenCalled();
  });

  it('borra cada archivo en su bucket y vuelve a listar para comprobar que no queda nada', async () => {
    const { deps, mocks, left } = setUp([
      ...photos(2),
      { bucket: 'exports', name: 'ana/copia.zip' },
    ]);

    await expect(call(deps)).resolves.toEqual({ status: 200, body: { removed: 3 } });
    expect(mocks.removeObjects.mock.calls).toEqual([
      ['progress-photos', ['ana/0.jpg', 'ana/1.jpg']],
      ['exports', ['ana/copia.zip']],
    ]);
    expect(mocks.listOrphans).toHaveBeenCalledTimes(2);
    expect(left()).toEqual([]);
    expect(mocks.log).not.toHaveBeenCalled();
  });

  it('va por tandas', async () => {
    const { deps, mocks, left } = setUp(photos(BATCH_OBJECTS + 1));

    await expect(call(deps)).resolves.toEqual({
      status: 200,
      body: { removed: BATCH_OBJECTS + 1 },
    });
    expect(mocks.removeObjects.mock.calls.map(([, names]) => names.length)).toEqual([
      BATCH_OBJECTS,
      1,
    ]);
    expect(left()).toEqual([]);
  });

  it('con demasiados para una llamada deja el resto para la siguiente, sin darlo por fallo', async () => {
    const { deps, left } = setUp(photos(BATCH_OBJECTS * MAX_ROUNDS + 5));

    await expect(call(deps)).resolves.toEqual({
      status: 200,
      body: { removed: BATCH_OBJECTS * MAX_ROUNDS },
    });
    expect(left()).toHaveLength(5);
    await expect(call(deps)).resolves.toEqual({ status: 200, body: { removed: 5 } });
  });

  it('si la lista falla lo dice, sin contar por qué', async () => {
    const { deps, mocks } = setUp(photos(1), {
      listOrphans: async () => {
        throw new Error('ana/0.jpg');
      },
    });

    await expect(call(deps)).resolves.toEqual({
      status: 500,
      body: { error: { code: 'server' }, removed: 0 },
    });
    expect(mocks.log.mock.calls).toEqual([
      ['purge_orphans.list_failed', { code: 'server', count: 0 }],
    ]);
  });

  it('si la lista falla después de borrar algo, cuenta lo borrado', async () => {
    const list = jest
      .fn<Promise<StoredObject[]>, [number]>()
      .mockResolvedValueOnce(photos(2))
      .mockRejectedValueOnce(new Error('ana/0.jpg'));
    const { deps, mocks } = setUp(photos(2), { listOrphans: list });

    await expect(call(deps)).resolves.toEqual({
      status: 500,
      body: { error: { code: 'server' }, removed: 2 },
    });
    expect(mocks.log.mock.calls).toEqual([
      ['purge_orphans.list_failed', { code: 'server', count: 2 }],
    ]);
  });

  it.each([
    [
      'Storage falla',
      async () => {
        throw new Error('ana/0.jpg');
      },
    ],
    ['Storage dice que sí pero no borra nada', async () => 0],
  ])('si %s, para y lo dice', async (_name, removeObjects) => {
    const remove = jest.fn<Promise<number>, [string, string[]]>(removeObjects);
    const { deps, mocks } = setUp(photos(1), { removeObjects: remove });

    await expect(call(deps)).resolves.toEqual({
      status: 500,
      body: { error: { code: 'server' }, removed: 0 },
    });
    expect(remove).toHaveBeenCalledTimes(1);
    expect(mocks.log.mock.calls).toEqual([
      ['purge_orphans.remove_failed', { code: 'server', count: 0 }],
    ]);
  });
});
