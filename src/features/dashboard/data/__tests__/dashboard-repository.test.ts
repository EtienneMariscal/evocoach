import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import { dashboardRepository } from '../dashboard-repository';

// La suite sustituye este repositorio por uno que responde «sin clientes» (`jest-setup.ts`): aquí se prueba el de verdad.
jest.unmock('@/features/dashboard/data/dashboard-repository');
jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

const mockGetSupabase = jest.mocked(getSupabase);

type Reply = { data: unknown; error: { code?: string; message?: string; details?: string } | null };

let reply: Reply;
let rpc: jest.Mock;

const SERVER_ROW = {
  client_id: 'cli-1',
  full_name: 'Ana Pérez',
  link_started_at: '2026-11-01T10:00:00+00:00',
  last_activity_at: '2026-12-16T09:00:00+00:00',
  days_inactive: 3,
  adherence_7d: 72,
  adherence_computed_at: '2026-12-17T08:00:00+00:00',
  last_checkin_at: '2026-12-10T08:00:00+00:00',
  checkins_to_review: 2,
  checkins_overdue: 1,
  flags: ['checkin_overdue', 'checkin_to_review'],
};

beforeEach(() => {
  reply = { data: [SERVER_ROW], error: null };
  rpc = jest.fn(() => Promise.resolve(reply));
  mockGetSupabase.mockReset().mockReturnValue({ rpc } as unknown as ReturnType<typeof getSupabase>);
});

/** Un fallo con datos de una persona dentro, que no debe llegar a ningún mensaje. */
const LEAKY_ERROR = {
  code: 'P0001',
  message: 'unexpected state for client Ana Pérez',
  details: 'Failing row contains (Ana Pérez)',
};

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Se esperaba un rechazo y la promesa se resolvió.');
}

describe('dashboardRepository.read', () => {
  it('llama a la RPC sin argumentos (así vale el umbral guardado del profesional)', async () => {
    await dashboardRepository.read();

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('get_dashboard');
  });

  it('devuelve cada fila con los nombres de la app', async () => {
    await expect(dashboardRepository.read()).resolves.toEqual([
      {
        clientId: 'cli-1',
        fullName: 'Ana Pérez',
        linkStartedAt: '2026-11-01T10:00:00+00:00',
        lastActivityAt: '2026-12-16T09:00:00+00:00',
        daysInactive: 3,
        adherence7d: 72,
        adherenceComputedAt: '2026-12-17T08:00:00+00:00',
        lastCheckinAt: '2026-12-10T08:00:00+00:00',
        checkinsToReview: 2,
        checkinsOverdue: 1,
        flags: ['checkin_overdue', 'checkin_to_review'],
      },
    ]);
  });

  it('conserva el orden que da el servidor', async () => {
    reply = {
      data: [
        { ...SERVER_ROW, client_id: 'cli-b' },
        { ...SERVER_ROW, client_id: 'cli-a' },
        { ...SERVER_ROW, client_id: 'cli-c' },
      ],
      error: null,
    };

    const rows = await dashboardRepository.read();

    expect(rows.map((r) => r.clientId)).toEqual(['cli-b', 'cli-a', 'cli-c']);
  });

  it('sin clientes devuelve una lista vacía', async () => {
    reply = { data: [], error: null };

    await expect(dashboardRepository.read()).resolves.toEqual([]);
  });

  it('acepta todos los campos que pueden ser nulos', async () => {
    reply = {
      data: [
        {
          ...SERVER_ROW,
          full_name: null,
          last_activity_at: null,
          adherence_7d: null,
          adherence_computed_at: null,
          last_checkin_at: null,
          flags: [],
        },
      ],
      error: null,
    };

    const [first] = await dashboardRepository.read();

    expect(first).toMatchObject({
      fullName: null,
      lastActivityAt: null,
      adherence7d: null,
      adherenceComputedAt: null,
      lastCheckinAt: null,
      flags: [],
    });
  });

  it('acepta los extremos de la adherencia: 0 y 100', async () => {
    reply = {
      data: [
        { ...SERVER_ROW, client_id: 'a', adherence_7d: 0 },
        { ...SERVER_ROW, client_id: 'b', adherence_7d: 100 },
      ],
      error: null,
    };

    const rows = await dashboardRepository.read();

    expect(rows.map((r) => r.adherence7d)).toEqual([0, 100]);
  });

  it('descarta las banderas que no conoce y conserva las demás en su orden', async () => {
    reply = {
      data: [
        { ...SERVER_ROW, flags: ['inactive', 'vip', 'low_adherence', 'checkin_to_review', ''] },
      ],
      error: null,
    };

    const [first] = await dashboardRepository.read();

    expect(first?.flags).toEqual(['inactive', 'low_adherence', 'checkin_to_review']);
  });

  describe('una respuesta con otra forma es un error desconocido, no un panel a medias', () => {
    it.each([
      ['no es una lista', { rows: [] }],
      ['no hay respuesta', null],
      ['una fila no es un objeto', ['cli-1']],
      ['falta el id del cliente', [{ ...SERVER_ROW, client_id: undefined }]],
      ['el id del cliente no es texto', [{ ...SERVER_ROW, client_id: 7 }]],
      ['el nombre no es texto ni nulo', [{ ...SERVER_ROW, full_name: 5 }]],
      ['falta el inicio del vínculo', [{ ...SERVER_ROW, link_started_at: null }]],
      ['los días sin actividad no son un número', [{ ...SERVER_ROW, days_inactive: '3' }]],
      ['los días sin actividad son negativos', [{ ...SERVER_ROW, days_inactive: -1 }]],
      ['los días sin actividad no son enteros', [{ ...SERVER_ROW, days_inactive: 1.5 }]],
      ['la adherencia pasa de 100', [{ ...SERVER_ROW, adherence_7d: 101 }]],
      ['la adherencia es negativa', [{ ...SERVER_ROW, adherence_7d: -1 }]],
      ['la adherencia no es entera', [{ ...SERVER_ROW, adherence_7d: 50.5 }]],
      ['la adherencia es texto', [{ ...SERVER_ROW, adherence_7d: '50' }]],
      ['los check-ins por revisar son negativos', [{ ...SERVER_ROW, checkins_to_review: -1 }]],
      ['los check-ins sin contestar no son enteros', [{ ...SERVER_ROW, checkins_overdue: 0.5 }]],
      ['las banderas no son una lista', [{ ...SERVER_ROW, flags: 'inactive' }]],
      ['una bandera no es texto', [{ ...SERVER_ROW, flags: [1] }]],
      ['las banderas son nulas', [{ ...SERVER_ROW, flags: null }]],
    ])('%s', async (_name, data) => {
      reply = { data, error: null };

      const error = await rejection(dashboardRepository.read());

      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('unknown');
    });
  });

  describe('los fallos del servidor se traducen y no dejan ver su mensaje', () => {
    it('quien no es profesional recibe «forbidden» (la RPC lo lanza con ese mensaje) ', async () => {
      reply = { data: null, error: { code: '42501', message: 'forbidden' } };

      const error = await rejection(dashboardRepository.read());

      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('forbidden');
    });

    it('un fallo con datos de una persona se queda en «desconocido» y no los deja ver', async () => {
      reply = { data: null, error: LEAKY_ERROR };

      const error = await rejection(dashboardRepository.read());

      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('unknown');
      expect(JSON.stringify(error)).not.toContain('Ana Pérez');
      expect(String((error as AppError).message)).not.toContain('Ana Pérez');
    });

    it('un error de red al llamar se traduce igual', async () => {
      rpc.mockRejectedValueOnce(new TypeError('Network request failed'));

      const error = await rejection(dashboardRepository.read());

      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('network');
    });

    it('un fallo del servidor (500) se marca reintentable', async () => {
      reply = { data: null, error: { code: 'XX000', message: 'boom (Ana Pérez)' } };

      const error = await rejection(dashboardRepository.read());

      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).retryable).toBe(true);
      expect(String((error as AppError).message)).not.toContain('Ana Pérez');
    });
  });
});

describe('umbral de inactividad (T8.4)', () => {
  let from: jest.Mock;
  let select: jest.Mock;
  let update: jest.Mock;
  let eq: jest.Mock;
  let selectAfterUpdate: jest.Mock;
  let maybeSingle: jest.Mock;
  let thresholdReply: Reply;

  beforeEach(() => {
    thresholdReply = { data: { inactivity_threshold_days: 3 }, error: null };
    maybeSingle = jest.fn(() => Promise.resolve(thresholdReply));
    // `select` cuelga de `eq` al leer, y `update` lleva `eq` y luego `select` al guardar: la misma cadena sirve para los dos.
    selectAfterUpdate = jest.fn(() => ({ maybeSingle }));
    eq = jest.fn(() => ({ maybeSingle, select: selectAfterUpdate }));
    select = jest.fn(() => ({ eq }));
    update = jest.fn(() => ({ eq }));
    from = jest.fn(() => ({ select, update }));
    mockGetSupabase
      .mockReset()
      .mockReturnValue({ from } as unknown as ReturnType<typeof getSupabase>);
  });

  describe('readThreshold', () => {
    it('lee la columna de la fila propia del profesional', async () => {
      await dashboardRepository.readThreshold('pro-1');

      expect(from).toHaveBeenCalledWith('professional_profiles');
      expect(select).toHaveBeenCalledWith('inactivity_threshold_days');
      expect(eq).toHaveBeenCalledWith('user_id', 'pro-1');
    });

    it('devuelve los días guardados', async () => {
      thresholdReply = { data: { inactivity_threshold_days: 12 }, error: null };

      await expect(dashboardRepository.readThreshold('pro-1')).resolves.toBe(12);
    });

    it('acepta los dos extremos del rango', async () => {
      thresholdReply = { data: { inactivity_threshold_days: 1 }, error: null };
      await expect(dashboardRepository.readThreshold('pro-1')).resolves.toBe(1);
      thresholdReply = { data: { inactivity_threshold_days: 30 }, error: null };
      await expect(dashboardRepository.readThreshold('pro-1')).resolves.toBe(30);
    });

    it('sin fila (no es profesional o no acabó el alta) es «no existe»', async () => {
      thresholdReply = { data: null, error: null };

      const error = await rejection(dashboardRepository.readThreshold('pro-1'));

      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('not_found');
    });

    it.each([
      ['no es un objeto', 'tres'],
      ['falta la columna', {}],
      ['no es un número', { inactivity_threshold_days: '3' }],
      ['no es entero', { inactivity_threshold_days: 2.5 }],
      ['es 0', { inactivity_threshold_days: 0 }],
      ['es 31', { inactivity_threshold_days: 31 }],
      ['es nulo', { inactivity_threshold_days: null }],
    ])('si %s, es un error desconocido', async (_name, data) => {
      thresholdReply = { data, error: null };

      const error = await rejection(dashboardRepository.readThreshold('pro-1'));

      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('unknown');
    });

    it('traduce el fallo del servidor sin dejar ver su mensaje', async () => {
      thresholdReply = { data: null, error: LEAKY_ERROR };

      const error = await rejection(dashboardRepository.readThreshold('pro-1'));

      expect(error).toBeInstanceOf(AppError);
      expect(String((error as AppError).message)).not.toContain('Ana Pérez');
    });

    it('un error de red al llamar se traduce igual', async () => {
      maybeSingle.mockRejectedValueOnce(new TypeError('Network request failed'));

      const error = await rejection(dashboardRepository.readThreshold('pro-1'));

      expect((error as AppError).code).toBe('network');
    });
  });

  describe('saveThreshold', () => {
    it('actualiza solo esa columna de la fila propia y pide la fila de vuelta', async () => {
      await dashboardRepository.saveThreshold('pro-1', 7);

      expect(from).toHaveBeenCalledWith('professional_profiles');
      expect(update).toHaveBeenCalledWith({ inactivity_threshold_days: 7 });
      expect(eq).toHaveBeenCalledWith('user_id', 'pro-1');
      expect(selectAfterUpdate).toHaveBeenCalledWith('inactivity_threshold_days');
      expect(select).not.toHaveBeenCalled();
    });

    it('devuelve lo que quedó guardado (lo que dice la base, no lo que se envió)', async () => {
      thresholdReply = { data: { inactivity_threshold_days: 7 }, error: null };

      await expect(dashboardRepository.saveThreshold('pro-1', 9)).resolves.toBe(7);
    });

    it('si ninguna fila cambió (no es suya o no existe) es «no existe»', async () => {
      thresholdReply = { data: null, error: null };

      const error = await rejection(dashboardRepository.saveThreshold('pro-1', 7));

      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('not_found');
    });

    it('una restricción de la base (CHECK) se traduce a validación sin su mensaje', async () => {
      thresholdReply = {
        data: null,
        error: {
          code: '23514',
          message: 'new row violates check constraint (Ana Pérez)',
          details: 'Failing row contains (Ana Pérez)',
        },
      };

      const error = await rejection(dashboardRepository.saveThreshold('pro-1', 40));

      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('validation');
      expect(String((error as AppError).message)).not.toContain('Ana Pérez');
    });

    it('un error de red al llamar se traduce igual', async () => {
      maybeSingle.mockRejectedValueOnce(new TypeError('Network request failed'));

      const error = await rejection(dashboardRepository.saveThreshold('pro-1', 7));

      expect((error as AppError).code).toBe('network');
    });

    it('una respuesta con otra forma es un error desconocido', async () => {
      thresholdReply = { data: { inactivity_threshold_days: 99 }, error: null };

      const error = await rejection(dashboardRepository.saveThreshold('pro-1', 7));

      expect((error as AppError).code).toBe('unknown');
    });
  });
});
