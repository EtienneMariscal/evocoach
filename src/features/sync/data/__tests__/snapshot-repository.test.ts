import snapshotSample from '@contracts/__tests__/fixtures/client-snapshot.json';

import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import { snapshotRepository } from '../snapshot-repository';

// `jest-setup.ts` lo sustituye por uno que siempre responde «sin red»: aquí se prueba el de verdad.
jest.unmock('@/features/sync/data/snapshot-repository');
jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

const mockGetSupabase = jest.mocked(getSupabase);

type Reply = { data: unknown; error: { code?: string; message?: string; details?: string } | null };

let reply: Reply;
let rpc: jest.Mock;

beforeEach(() => {
  reply = { data: snapshotSample, error: null };
  rpc = jest.fn(() => Promise.resolve(reply));
  mockGetSupabase.mockReset().mockReturnValue({ rpc } as unknown as ReturnType<typeof getSupabase>);
});

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Se esperaba un rechazo y la promesa se resolvió.');
}

describe('snapshotRepository.get', () => {
  it('llama a get_client_snapshot con la ventana y devuelve el snapshot validado', async () => {
    const snapshot = await snapshotRepository.get('2026-12-02', '2026-12-16');

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('get_client_snapshot', {
      p_from: '2026-12-02',
      p_to: '2026-12-16',
    });
    expect(snapshot.from).toBe('2026-12-02');
    expect(snapshot.plans.map((plan) => plan.kind).sort()).toEqual(['diet', 'routine']);
    expect(snapshot.meal_completions).toHaveLength(2);
    expect(snapshot.workouts).toHaveLength(7);
  });

  it('una ventana al revés o de más de 62 días ni se manda: es validation', async () => {
    const reversed = await rejection(snapshotRepository.get('2026-12-16', '2026-12-02'));
    expect(reversed).toBeInstanceOf(AppError);
    expect((reversed as AppError).code).toBe('validation');

    const tooLong = await rejection(snapshotRepository.get('2026-01-01', '2026-12-31'));
    expect((tooLong as AppError).code).toBe('validation');

    const notDates = await rejection(snapshotRepository.get('ayer', 'mañana'));
    expect((notDates as AppError).code).toBe('validation');

    expect(rpc).not.toHaveBeenCalled();
  });

  it('una respuesta con otra forma es unknown, nunca un dato a medias', async () => {
    reply = { data: { ...snapshotSample, plans: 'no son planes' }, error: null };
    const error = await rejection(snapshotRepository.get('2026-12-02', '2026-12-16'));
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('unknown');

    reply = { data: null, error: null };
    expect(
      ((await rejection(snapshotRepository.get('2026-12-02', '2026-12-16'))) as AppError).code,
    ).toBe('unknown');
  });

  it('un fallo de la base se traduce a AppError y no deja ver su mensaje', async () => {
    reply = {
      data: null,
      error: {
        code: '23514',
        message: 'new row violates check constraint (Ana Pérez, 72,5 kg)',
        details: 'Failing row contains (Ana Pérez)',
      },
    };
    const error = await rejection(snapshotRepository.get('2026-12-02', '2026-12-16'));
    expect(error).toBeInstanceOf(AppError);
    expect(JSON.stringify(error)).not.toMatch(/Ana|72,5/u);
    expect((error as AppError).message).not.toMatch(/Ana|72,5/u);
  });

  it('una excepción de red (sin conexión) es un AppError de red', async () => {
    rpc.mockRejectedValueOnce(new TypeError('Network request failed'));
    const error = await rejection(snapshotRepository.get('2026-12-02', '2026-12-16'));
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).kind).toBe('network');
  });
});
