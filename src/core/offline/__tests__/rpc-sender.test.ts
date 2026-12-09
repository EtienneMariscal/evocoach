import { AppError } from '@/core/errors';

import { createRpcSender, type RpcClient } from '../rpc-sender';
import type { SendContext } from '../sync-engine';
import { toNewEntry, type SyncWrite } from '../sync-writes';
import { entry as baseEntry } from '@/testing/outbox-fixtures';

const MEAL = '0193c3a4-0000-7000-8000-000000000001';
const RECORD = '0193c3a4-0000-7000-8000-000000000003';
const DAY = '2026-12-09';
const AT = '2026-12-09T10:11:12.123Z';

const ok = { data: null, error: null };

function setup(reply: unknown = ok) {
  const upsert = jest.fn((..._args: unknown[]) => Promise.resolve(reply as typeof ok));
  const remove = jest.fn((..._args: unknown[]) => Promise.resolve(reply as typeof ok));
  const client: RpcClient = {
    upsert_meal_completion: upsert as RpcClient['upsert_meal_completion'],
    delete_meal_completion: remove as RpcClient['delete_meal_completion'],
  };
  const context: SendContext = { signal: new AbortController().signal };
  return { send: createRpcSender(client), upsert, remove, context };
}

const rowOf = (write: SyncWrite) => ({
  ...baseEntry(),
  ...toNewEntry('user-1', write, '0193c3a4-0000-7000-8000-000000000004'),
});

const UPSERT: SyncWrite = {
  entity: 'meal_completion',
  op: 'upsert',
  payload: { id: RECORD, meal_id: MEAL, local_date: DAY, status: 'done', client_updated_at: AT },
};
const DELETE: SyncWrite = {
  entity: 'meal_completion',
  op: 'delete',
  payload: { meal_id: MEAL, local_date: DAY, client_updated_at: AT },
};

async function codeOfRejection(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return error instanceof AppError ? error.code : `no es AppError: ${String(error)}`;
  }
  return 'no rechazó';
}

describe('createRpcSender', () => {
  it('un alta de comida llama a upsert_meal_completion con los argumentos del contrato y la señal', async () => {
    const { send, upsert, remove, context } = setup();
    await send(rowOf(UPSERT), context);
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledWith(
      {
        p_id: RECORD,
        p_meal_id: MEAL,
        p_local_date: DAY,
        p_status: 'done',
        p_client_updated_at: AT,
      },
      context.signal,
    );
    // `toHaveBeenCalledWith` da por iguales dos señales distintas: la identidad se comprueba aparte.
    expect(upsert.mock.calls[0]?.[1]).toBe(context.signal);
    expect(remove).not.toHaveBeenCalled();
  });

  it('desmarcar llama a delete_meal_completion por clave natural, sin id', async () => {
    const { send, upsert, remove, context } = setup();
    await send(rowOf(DELETE), context);
    expect(remove).toHaveBeenCalledWith(
      { p_meal_id: MEAL, p_local_date: DAY, p_client_updated_at: AT },
      context.signal,
    );
    expect(remove.mock.calls[0]?.[1]).toBe(context.signal);
    expect(upsert).not.toHaveBeenCalled();
  });

  it('reenviar la misma fila manda EXACTAMENTE lo mismo (la RPC es idempotente)', async () => {
    const { send, upsert, context } = setup();
    const row = rowOf(UPSERT);
    await send(row, context);
    await send(row, context);
    expect(upsert.mock.calls[0]).toEqual(upsert.mock.calls[1]);
  });

  it.each([
    ['forbidden', 'forbidden'],
    ['plan_archived', 'plan_archived'],
    ['validation', 'validation'],
    ['conflict', 'conflict'],
  ])('el código %s de la RPC sale como el AppError de ese código', async (message, code) => {
    const { send, context } = setup({
      data: null,
      error: { code: 'P0001', message, details: null, hint: null },
    });
    expect(await codeOfRejection(send(rowOf(UPSERT), context))).toBe(code);
  });

  it('un fetch roto (sin red) sale como network, que el motor espera y reintenta', async () => {
    const upsert = jest.fn(() => Promise.reject(new TypeError('Network request failed')));
    const send = createRpcSender({
      upsert_meal_completion: upsert,
      delete_meal_completion: jest.fn(),
    } as unknown as RpcClient);
    expect(
      await codeOfRejection(send(rowOf(UPSERT), { signal: new AbortController().signal })),
    ).toBe('network');
  });

  it('una fila que no se entiende da validation y no llama a nada', async () => {
    const { send, upsert, remove, context } = setup();
    const row = { ...rowOf(UPSERT), entity: 'weight' };
    expect(await codeOfRejection(send(row, context))).toBe('validation');
    expect(await codeOfRejection(send({ ...rowOf(UPSERT), payload: '{}' }, context))).toBe(
      'validation',
    );
    expect(upsert).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it('el error del servidor no lleva datos de la fila', async () => {
    const { send, context } = setup({
      data: null,
      error: {
        code: '23514',
        message: 'new row violates check constraint',
        details: 'Failing row contains (72,5 kg, nota)',
        hint: null,
      },
    });
    try {
      await send(rowOf(UPSERT), context);
      throw new Error('debía rechazar');
    } catch (error) {
      expect(JSON.stringify(error)).not.toContain('72,5');
      expect(JSON.stringify(error)).not.toContain('nota');
    }
  });
});
