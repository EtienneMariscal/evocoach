import {
  CLAIM_ACCOUNTS,
  createDeleteAccountHandler,
  LIST_OBJECTS,
  MAX_ROUNDS,
  REMOVE_OBJECTS,
  SECRET_HEADER,
  type DeleteAccountDeps,
  type StoredObject,
} from '../handler';

// Un secreto inventado, sin forma de clave y de poca entropía a propósito: el escáner de secretos del CI marca las dos cosas.
const SECRET = 'prueba-prueba-prueba';

const photo = (user: string, index: number): StoredObject => ({
  bucket: 'progress-photos',
  name: `${user}/${index}.jpg`,
});

/** Un Storage de mentira: lo que se borra deja de salir en la lista. `order` anota lo que pasa, en orden. */
function setUp(
  files: Record<string, StoredObject[]> = {},
  overrides: Partial<DeleteAccountDeps> = {},
) {
  let stored = files;
  const order: string[] = [];
  const mocks = {
    claimAccounts: jest.fn(async () => ['ana', 'beto']),
    listObjects: jest.fn(async (user: string, limit: number) =>
      (stored[user] ?? []).slice(0, limit),
    ),
    removeObjects: jest.fn(async (bucket: string, names: string[]) => {
      order.push(`remove:${bucket}:${names.length}`);
      const gone = (object: StoredObject) =>
        object.bucket === bucket && names.includes(object.name);
      const removed = Object.values(stored).flat().filter(gone).length;
      stored = Object.fromEntries(
        Object.entries(stored).map(([user, objects]) => [
          user,
          objects.filter((object) => !gone(object)),
        ]),
      );
      return removed;
    }),
    deleteUser: jest.fn(async (user: string) => {
      order.push(`delete:${user}`);
    }),
    log: jest.fn(),
  };
  const deps: DeleteAccountDeps = { secret: SECRET, ...mocks, ...overrides };
  return { deps, mocks, order, left: () => Object.values(stored).flat() };
}

async function call(
  deps: DeleteAccountDeps,
  { method = 'POST', secret = SECRET }: { method?: string; secret?: string | null } = {},
) {
  const response = await createDeleteAccountHandler(deps)(
    new Request('http://localhost/functions/v1/delete-account', {
      method,
      headers: secret === null ? {} : { [SECRET_HEADER]: secret },
    }),
  );
  return { status: response.status, body: (await response.json()) as unknown };
}

describe('delete-account', () => {
  describe('quién puede llamarla', () => {
    it.each([
      ['otro método', { method: 'GET' }, SECRET, 405, 'validation'],
      ['sin el secreto', { secret: null }, SECRET, 401, 'auth'],
      ['con otro secreto', { secret: 'otro' }, SECRET, 401, 'auth'],
      ['con la función sin configurar', { secret: '' }, undefined, 500, 'server'],
    ] as const)('%s no reclama nada', async (_name, options, secret, status, code) => {
      const { deps, mocks } = setUp({}, { secret });

      await expect(call(deps, options)).resolves.toEqual({ status, body: { error: { code } } });
      expect(mocks.claimAccounts).not.toHaveBeenCalled();
    });
  });

  it('borra primero los archivos de cada cuenta, de todos sus buckets, y después el usuario', async () => {
    const { deps, mocks, order, left } = setUp({
      ana: [photo('ana', 1), photo('ana', 2), { bucket: 'exports', name: 'ana/copia.zip' }],
    });

    await expect(call(deps)).resolves.toEqual({ status: 200, body: { deleted: 2, failed: 0 } });
    expect(mocks.claimAccounts).toHaveBeenCalledWith(CLAIM_ACCOUNTS);
    expect(order).toEqual([
      'remove:progress-photos:2',
      'remove:exports:1',
      'delete:ana',
      'delete:beto',
    ]);
    expect(left()).toEqual([]);
    expect(mocks.log).not.toHaveBeenCalled();
  });

  it('con muchos archivos los borra por tandas hasta que la lista sale vacía', async () => {
    const total = LIST_OBJECTS + REMOVE_OBJECTS + 1;
    const { deps, mocks, order, left } = setUp(
      { ana: Array.from({ length: total }, (_, index) => photo('ana', index)) },
      { claimAccounts: jest.fn(async () => ['ana']) },
    );

    await expect(call(deps)).resolves.toMatchObject({ body: { deleted: 1, failed: 0 } });
    expect(left()).toEqual([]);
    expect(mocks.listObjects.mock.calls).toEqual([
      ['ana', LIST_OBJECTS],
      ['ana', LIST_OBJECTS],
      ['ana', LIST_OBJECTS],
    ]);
    expect(Math.max(...mocks.removeObjects.mock.calls.map(([, names]) => names.length))).toBe(
      REMOVE_OBJECTS,
    );
    expect(order.at(-1)).toBe('delete:ana');
  });

  it('si un borrado no quita nada, no insiste', async () => {
    const removeObjects = jest.fn(async () => 0);
    const { deps } = setUp({ ana: [photo('ana', 1)] }, { removeObjects });

    await expect(call(deps)).resolves.toMatchObject({ body: { deleted: 1, failed: 1 } });
    expect(removeObjects).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['Storage falla', { removeObjects: () => Promise.reject(new Error('ana/1.jpg')) }],
    ['Storage dice que sí pero no borra nada', { removeObjects: () => Promise.resolve(0) }],
    ['no se pueden listar', { listObjects: () => Promise.reject(new Error('ana')) }],
  ] satisfies [string, Partial<DeleteAccountDeps>][])(
    'si %s, NO borra el usuario y lo deja para otra pasada',
    async (_name, overrides) => {
      const { deps, mocks } = setUp(
        { ana: [photo('ana', 1)] },
        { claimAccounts: jest.fn(async () => ['ana']), ...overrides },
      );

      await expect(call(deps)).resolves.toEqual({ status: 500, body: { deleted: 0, failed: 1 } });
      expect(mocks.deleteUser).not.toHaveBeenCalled();
      expect(mocks.log.mock.calls).toEqual([['delete_account.storage_failed', { code: 'server' }]]);
    },
  );

  it('no da vueltas sin fin si los archivos no se acaban', async () => {
    const removeObjects = jest.fn(async () => 1);
    const { deps, mocks } = setUp(
      {},
      {
        claimAccounts: async () => ['ana'],
        listObjects: async () => [photo('ana', 1)],
        removeObjects,
      },
    );

    await expect(call(deps)).resolves.toMatchObject({ body: { deleted: 0, failed: 1 } });
    expect(removeObjects).toHaveBeenCalledTimes(MAX_ROUNDS);
    expect(mocks.deleteUser).not.toHaveBeenCalled();
  });

  it('una cuenta que falla no frena a las demás', async () => {
    const deleteUser = jest.fn(async (user: string) => {
      if (user === 'ana') {
        throw new Error('ana');
      }
    });
    const { deps, mocks } = setUp({}, { deleteUser });

    await expect(call(deps)).resolves.toEqual({ status: 500, body: { deleted: 1, failed: 1 } });
    expect(deleteUser.mock.calls).toEqual([['ana'], ['beto']]);
    expect(mocks.log.mock.calls).toEqual([['delete_account.user_failed', { code: 'server' }]]);
  });

  it('sin ninguna vencida no hace nada, y si no se pueden reclamar lo dice', async () => {
    const idle = setUp({}, { claimAccounts: jest.fn(async () => []) });
    await expect(call(idle.deps)).resolves.toEqual({
      status: 200,
      body: { deleted: 0, failed: 0 },
    });
    expect(idle.mocks.listObjects).not.toHaveBeenCalled();

    const broken = setUp({}, { claimAccounts: () => Promise.reject(new Error('detalle')) });
    await expect(call(broken.deps)).resolves.toEqual({
      status: 500,
      body: { error: { code: 'server' } },
    });
    expect(broken.mocks.log.mock.calls).toEqual([
      ['delete_account.claim_failed', { code: 'server' }],
    ]);
  });
});
