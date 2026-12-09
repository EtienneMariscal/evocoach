import { AppError } from '@/core/errors';

import type { SyncSession } from '../sync-session';
import { clearActiveSyncSession, enqueueSyncWrite, setActiveSyncSession } from '../sync-writer';
import type { SyncWrite } from '../sync-writes';

const MEAL = '0193c3a4-0000-7000-8000-000000000001';
const RECORD = '0193c3a4-0000-7000-8000-000000000003';

const WRITE: SyncWrite = {
  entity: 'meal_completion',
  op: 'upsert',
  payload: {
    id: RECORD,
    meal_id: MEAL,
    local_date: '2026-12-09',
    status: 'done',
    client_updated_at: '2026-12-09T10:11:12.123Z',
  },
};

function fakeSession(
  userId: string,
  enqueue: jest.Mock = jest.fn(() => Promise.resolve({})),
): SyncSession {
  return { userId, enqueue } as unknown as SyncSession;
}

async function codeOfRejection(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return error instanceof AppError ? error.code : `no es AppError: ${String(error)}`;
  }
  return 'no rechazó';
}

afterEach(() => {
  setActiveSyncSession(null);
});

describe('enqueueSyncWrite', () => {
  it('guarda la escritura en la cola de la sesión activa, con la cuenta y la clave de orden', async () => {
    const enqueue = jest.fn(() => Promise.resolve({}));
    setActiveSyncSession(fakeSession('user-1', enqueue));
    await enqueueSyncWrite('user-1', WRITE);
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        entity: 'meal_completion',
        op: 'upsert',
        entityKey: `meal_completion:${MEAL}:2026-12-09`,
      }),
    );
  });

  it('la fila lleva un id de fila nuevo (UUIDv7) en cada escritura, distinto del id del registro', async () => {
    const enqueue = jest.fn((_entry: { id: string }) => Promise.resolve({}));
    setActiveSyncSession(fakeSession('user-1', enqueue));
    await enqueueSyncWrite('user-1', WRITE);
    await enqueueSyncWrite('user-1', WRITE);
    const [first, second] = enqueue.mock.calls.map(([entry]) => entry.id);
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(second).not.toBe(first);
    expect(first).not.toBe(RECORD);
  });

  it('sin sesión de sincronización lanza local_storage (no se manda nada al servidor)', async () => {
    expect(await codeOfRejection(enqueueSyncWrite('user-1', WRITE))).toBe('local_storage');
  });

  it('la sesión de OTRA cuenta no vale (el cambio de cuenta no escribe en la cola ajena)', async () => {
    const enqueue = jest.fn(() => Promise.resolve({}));
    setActiveSyncSession(fakeSession('user-2', enqueue));
    expect(await codeOfRejection(enqueueSyncWrite('user-1', WRITE))).toBe('local_storage');
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('retirar la sesión (null) deja de escribir', async () => {
    setActiveSyncSession(fakeSession('user-1'));
    setActiveSyncSession(null);
    expect(await codeOfRejection(enqueueSyncWrite('user-1', WRITE))).toBe('local_storage');
  });

  it('retirar una sesión que YA no es la activa no quita la que la sustituyó', async () => {
    const old = fakeSession('user-1');
    const current = fakeSession('user-1');
    setActiveSyncSession(old);
    setActiveSyncSession(current);

    clearActiveSyncSession(old);

    await enqueueSyncWrite('user-1', WRITE);
    expect(current.enqueue).toHaveBeenCalledTimes(1);
    expect(old.enqueue).not.toHaveBeenCalled();
  });

  it('clearActiveSyncSession retira la sesión que sí es la activa', async () => {
    const session = fakeSession('user-1');
    setActiveSyncSession(session);

    clearActiveSyncSession(session);

    expect(await codeOfRejection(enqueueSyncWrite('user-1', WRITE))).toBe('local_storage');
  });

  it('si la base falla lanza local_storage, sin repetir el error de la base', async () => {
    setActiveSyncSession(
      fakeSession(
        'user-1',
        jest.fn(() => Promise.reject(new Error('SQLITE_FULL: 72,5 kg'))),
      ),
    );
    try {
      await enqueueSyncWrite('user-1', WRITE);
      throw new Error('debía rechazar');
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('local_storage');
      expect(JSON.stringify(error)).not.toContain('72,5');
    }
  });

  it('una escritura que no cumple el contrato da validation y no llega a la cola', async () => {
    const enqueue = jest.fn(() => Promise.resolve({}));
    setActiveSyncSession(fakeSession('user-1', enqueue));
    const bad = {
      ...WRITE,
      payload: { ...WRITE.payload, status: 'a_medias' },
    } as unknown as SyncWrite;
    expect(await codeOfRejection(enqueueSyncWrite('user-1', bad))).toBe('validation');
    expect(enqueue).not.toHaveBeenCalled();
  });
});
