import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';
import { toLocalDate } from '@/core/utils/local-date';

import { routineRepository } from '../routine-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

const mockGetSupabase = jest.mocked(getSupabase);

type Reply = { data: unknown; error: { code?: string; message?: string } | null };

let reply: Reply;
let from: jest.Mock;
let select: jest.Mock;
let eq: jest.Mock;
let maybeSingle: jest.Mock;

const CATALOG_ROW = {
  muscle_group: 'Pecho',
  equipment: 'Barra',
  instructions: 'Baja la barra al pecho y empuja.',
  video_url: 'https://example.com/press',
};

const EXERCISE_ROW = {
  id: 'e1',
  position: 0,
  exercise_name: 'Press banca',
  sets: 4,
  reps_min: 6,
  reps_max: 8,
  rest_seconds: 120,
  target_rpe: 8.5,
  notes: 'Pausa de un segundo en el pecho.',
  exercises: CATALOG_ROW,
};

const PUBLISHED_AT = '2026-12-01T10:00:00Z';

const PLAN_ROW = {
  id: 'plan-1',
  name: 'Fuerza',
  starts_on: null,
  published_at: PUBLISHED_AT,
  plan_days: [],
};

beforeEach(() => {
  reply = { data: null, error: null };
  maybeSingle = jest.fn(() => Promise.resolve(reply));
  eq = jest.fn(() => ({ eq, maybeSingle }));
  select = jest.fn(() => ({ eq }));
  from = jest.fn(() => ({ select }));
  mockGetSupabase
    .mockReset()
    .mockReturnValue({ from } as unknown as ReturnType<typeof getSupabase>);
});

describe('routineRepository.activeRoutine', () => {
  it('pide SOLO la rutina activa de ese cliente, con todo embebido en una consulta', async () => {
    await routineRepository.activeRoutine('cli-1');

    expect(from).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith('plans');
    expect(select).toHaveBeenCalledTimes(1);
    expect(String(select.mock.calls[0]?.[0])).toBe(
      'id, name, starts_on, published_at, plan_days(id, position, name, weekdays, routine_exercises(id, position, exercise_name, sets, reps_min, reps_max, rest_seconds, target_rpe, notes, exercises(muscle_group, equipment, instructions, video_url)))',
    );
    // La RLS deja leer también el histórico (archivados): hay que pedir el activo, y de rutina, y del propio cliente.
    expect(eq.mock.calls).toEqual([
      ['client_id', 'cli-1'],
      ['kind', 'routine'],
      ['status', 'active'],
    ]);
    expect(maybeSingle).toHaveBeenCalledTimes(1);
  });

  it('sin rutina vigente devuelve null', async () => {
    reply = { data: null, error: null };

    await expect(routineRepository.activeRoutine('cli-1')).resolves.toBeNull();
  });

  it('una rutina sin días sale con la lista de días vacía', async () => {
    reply = { data: PLAN_ROW, error: null };

    await expect(routineRepository.activeRoutine('cli-1')).resolves.toEqual({
      id: 'plan-1',
      name: 'Fuerza',
      startsOn: null,
      publishedOn: toLocalDate(new Date(PUBLISHED_AT)),
      days: [],
    });
  });

  it('el día de publicación es el del dispositivo, no el de UTC', async () => {
    reply = { data: { ...PLAN_ROW, published_at: '2026-12-05T23:30:00Z' }, error: null };

    const plan = await routineRepository.activeRoutine('cli-1');

    expect(plan?.publishedOn).toBe(toLocalDate(new Date('2026-12-05T23:30:00Z')));
  });

  it('lo devuelve por orden de posición y con los nombres del dominio', async () => {
    reply = {
      data: {
        ...PLAN_ROW,
        starts_on: '2026-12-01',
        plan_days: [
          {
            id: 'd2',
            position: 1,
            name: null,
            weekdays: null,
            routine_exercises: [],
          },
          {
            id: 'd1',
            position: 0,
            name: 'Empuje',
            weekdays: [1, 4],
            routine_exercises: [
              { ...EXERCISE_ROW, id: 'e2', position: 1, exercise_name: 'Fondos' },
              EXERCISE_ROW,
            ],
          },
        ],
      },
      error: null,
    };

    const plan = await routineRepository.activeRoutine('cli-1');

    expect(plan?.startsOn).toBe('2026-12-01');
    expect(plan?.days.map((day) => day.id)).toEqual(['d1', 'd2']);
    expect(plan?.days[0]).toEqual({
      id: 'd1',
      position: 0,
      name: 'Empuje',
      weekdays: [1, 4],
      exercises: [
        {
          id: 'e1',
          position: 0,
          name: 'Press banca',
          sets: 4,
          repsMin: 6,
          repsMax: 8,
          restSeconds: 120,
          targetRpe: 8.5,
          notes: 'Pausa de un segundo en el pecho.',
          info: {
            muscleGroup: 'Pecho',
            equipment: 'Barra',
            instructions: 'Baja la barra al pecho y empuja.',
            videoUrl: 'https://example.com/press',
          },
        },
        expect.objectContaining({ id: 'e2', name: 'Fondos', position: 1 }),
      ],
    });
  });

  it('un día sin días de la semana (null) sale con la lista vacía', async () => {
    reply = {
      data: {
        ...PLAN_ROW,
        plan_days: [{ id: 'd1', position: 0, name: null, weekdays: null, routine_exercises: [] }],
      },
      error: null,
    };

    const plan = await routineRepository.activeRoutine('cli-1');

    expect(plan?.days[0]?.weekdays).toEqual([]);
  });

  it('un ejercicio que ya no está en el catálogo sale con la copia del nombre y sin ficha', async () => {
    reply = {
      data: {
        ...PLAN_ROW,
        plan_days: [
          {
            id: 'd1',
            position: 0,
            name: null,
            weekdays: [],
            routine_exercises: [{ ...EXERCISE_ROW, exercises: null }],
          },
        ],
      },
      error: null,
    };

    const plan = await routineRepository.activeRoutine('cli-1');

    expect(plan?.days[0]?.exercises[0]).toEqual(
      expect.objectContaining({ name: 'Press banca', info: null }),
    );
  });

  it('el campo opcional que viene nulo se queda en null (descanso, RPE, nota y ficha a medias)', async () => {
    reply = {
      data: {
        ...PLAN_ROW,
        plan_days: [
          {
            id: 'd1',
            position: 0,
            name: null,
            weekdays: [],
            routine_exercises: [
              {
                ...EXERCISE_ROW,
                rest_seconds: null,
                target_rpe: null,
                notes: null,
                exercises: {
                  muscle_group: null,
                  equipment: null,
                  instructions: null,
                  video_url: null,
                },
              },
            ],
          },
        ],
      },
      error: null,
    };

    const plan = await routineRepository.activeRoutine('cli-1');

    expect(plan?.days[0]?.exercises[0]).toEqual(
      expect.objectContaining({
        restSeconds: null,
        targetRpe: null,
        notes: null,
        info: { muscleGroup: null, equipment: null, instructions: null, videoUrl: null },
      }),
    );
  });

  it('descarta un enlace de vídeo que no es https (aunque la base ya lo impida)', async () => {
    reply = {
      data: {
        ...PLAN_ROW,
        plan_days: [
          {
            id: 'd1',
            position: 0,
            name: null,
            weekdays: [],
            routine_exercises: [
              {
                ...EXERCISE_ROW,
                exercises: { ...CATALOG_ROW, video_url: 'javascript:alert(1)' },
              },
            ],
          },
        ],
      },
      error: null,
    };

    const plan = await routineRepository.activeRoutine('cli-1');

    expect(plan?.days[0]?.exercises[0]?.info?.videoUrl).toBeNull();
  });

  it.each([
    ['sin nombre', { ...PLAN_ROW, name: undefined }],
    ['con los días como texto', { ...PLAN_ROW, plan_days: 'ninguno' }],
    ['sin la lista de días', { ...PLAN_ROW, plan_days: undefined }],
    [
      'con las series como texto',
      {
        ...PLAN_ROW,
        plan_days: [
          {
            id: 'd1',
            position: 0,
            name: null,
            weekdays: [],
            routine_exercises: [{ ...EXERCISE_ROW, sets: '3' }],
          },
        ],
      },
    ],
    [
      'sin el campo del catálogo (ni siquiera nulo)',
      {
        ...PLAN_ROW,
        plan_days: [
          {
            id: 'd1',
            position: 0,
            name: null,
            weekdays: [],
            routine_exercises: [{ ...EXERCISE_ROW, exercises: undefined }],
          },
        ],
      },
    ],
    ['sin fecha de publicación', { ...PLAN_ROW, published_at: null }],
    ['con una fecha de publicación que no es fecha', { ...PLAN_ROW, published_at: 'ayer' }],
  ])('una respuesta %s es un error desconocido', async (_name, data) => {
    reply = { data, error: null };

    await expect(routineRepository.activeRoutine('cli-1')).rejects.toMatchObject({
      code: 'unknown',
    });
  });

  it('traduce el error del servidor a un AppError, sin conservar su mensaje', async () => {
    reply = { data: null, error: { code: '42501', message: 'secreto del servidor' } };

    const failure = await routineRepository.activeRoutine('cli-1').catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(JSON.stringify(failure)).not.toContain('secreto del servidor');
  });

  it('un fallo de red al preguntar sale como network', async () => {
    maybeSingle.mockRejectedValue(new TypeError('Network request failed'));

    await expect(routineRepository.activeRoutine('cli-1')).rejects.toMatchObject({
      code: 'network',
    });
  });
});
