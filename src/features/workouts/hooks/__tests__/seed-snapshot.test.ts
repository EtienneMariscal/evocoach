import { QueryClient } from '@tanstack/react-query';

import snapshotSample from '@contracts/__tests__/fixtures/client-snapshot.json';
import { clientSnapshotSchema, type ClientSnapshot } from '@contracts/sync';

import { RECENT_WORKOUTS_LIMIT } from '../../data/workout-sessions-repository';
import { routineRepository } from '../../data/routine-repository';
import type { PastWorkout } from '../../domain/last-time';
import type { WorkoutPlan } from '../../domain/routine';
import { prefetchActiveRoutine, seedRecentWorkouts } from '../seed-snapshot';
import { activeRoutineKey } from '../use-active-routine';
import { recentWorkoutsKey } from '../workout-keys';

jest.mock('../../data/routine-repository', () => ({
  routineRepository: { activeRoutine: jest.fn() },
}));

const mockActiveRoutine = jest.mocked(routineRepository.activeRoutine);

const USER = 'cli-1';
const snapshot = clientSnapshotSchema.parse(snapshotSample);
const routine = snapshot.plans.find((plan) => plan.kind === 'routine');
const DAY_WITH_SETS = '__día con series__';

type Workout = ClientSnapshot['workouts'][number];

let client: QueryClient;

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mockActiveRoutine.mockReset();
});

afterEach(() => {
  client.clear();
});

const FAR_FUTURE = () => Date.now() + 10_000;

/** El día de la rutina del fixture en el que hay un entreno terminado con series. */
function dayWithSets(): string {
  const workout = snapshot.workouts.find((candidate) => candidate.sets.length > 0);
  if (workout === undefined) {
    throw new Error(DAY_WITH_SETS);
  }
  return workout.plan_day_id;
}

describe('seedRecentWorkouts', () => {
  it('siembra, por cada día de la rutina, sus entrenos TERMINADOS con las series que se enseñan', () => {
    const seeded = seedRecentWorkouts(client, USER, snapshot, FAR_FUTURE());

    expect(seeded).toBe(routine?.days.length);
    const recent = client.getQueryData<readonly PastWorkout[]>(
      recentWorkoutsKey(USER, dayWithSets()),
    );
    // El fixture trae un entreno terminado con series y uno omitido en ese día: solo cuenta el terminado.
    expect(recent).toHaveLength(1);
    const first = recent?.[0];
    const original = snapshot.workouts.find((workout) => workout.sets.length > 0);
    expect(first?.id).toBe(original?.id);
    expect(first?.localDate).toBe(original?.local_date);
    expect(first?.sets).toHaveLength(3);
    const set = original?.sets[0];
    expect(first?.sets[0]).toEqual({
      routineExerciseId: set?.routine_exercise_id,
      setIndex: set?.set_index,
      reps: set?.reps,
      weightKg: set?.weight_kg,
    });
    // No se cuelan campos que la pantalla no usa (rpe, hora de la serie…).
    expect(Object.keys(first?.sets[0] ?? {}).sort()).toEqual([
      'reps',
      'routineExerciseId',
      'setIndex',
      'weightKg',
    ]);
  });

  it('un día sin entrenos terminados queda con una lista vacía (no «sin leer»)', () => {
    const empty = routine?.days.find(
      (day) =>
        day.id !== dayWithSets() &&
        !snapshot.workouts.some(
          (workout) =>
            workout.plan_day_id === day.id &&
            workout.status === 'completed' &&
            workout.sets.length > 0,
        ),
    );
    const onlyOmitted: Pick<ClientSnapshot, 'plans' | 'workouts'> = {
      plans: snapshot.plans,
      workouts: snapshot.workouts.filter((workout) => workout.status !== 'completed'),
    };

    seedRecentWorkouts(client, USER, onlyOmitted, FAR_FUTURE());

    for (const day of routine?.days ?? []) {
      expect(client.getQueryData(recentWorkoutsKey(USER, day.id))).toEqual([]);
    }
    expect(empty).toBeDefined();
  });

  it('no cuenta los entrenos en curso ni los omitidos', () => {
    const day = routine?.days[0];
    const make = (id: string, status: Workout['status'], localDate: string): Workout => ({
      id,
      plan_id: routine?.id ?? '',
      plan_day_id: day?.id ?? '',
      local_date: localDate,
      status,
      started_at: null,
      finished_at: null,
      notes: null,
      client_updated_at: '2026-12-09T10:00:00Z',
      sets: [],
    });
    const only: Pick<ClientSnapshot, 'plans' | 'workouts'> = {
      plans: snapshot.plans,
      workouts: [
        make('w-curso', 'in_progress', '2026-12-10'),
        make('w-omitido', 'skipped', '2026-12-09'),
        make('w-hecho', 'completed', '2026-12-08'),
      ],
    };

    seedRecentWorkouts(client, USER, only, FAR_FUTURE());

    const recent = client.getQueryData<readonly PastWorkout[]>(
      recentWorkoutsKey(USER, day?.id ?? ''),
    );
    expect(recent?.map((workout) => workout.id)).toEqual(['w-hecho']);
  });

  it('deja los más recientes primero y solo RECENT_WORKOUTS_LIMIT de ellos', () => {
    const day = routine?.days[0];
    const make = (id: string, localDate: string, finishedAt: string | null): Workout => ({
      id,
      plan_id: routine?.id ?? '',
      plan_day_id: day?.id ?? '',
      local_date: localDate,
      status: 'completed',
      started_at: '2026-12-01T09:00:00Z',
      finished_at: finishedAt,
      notes: null,
      client_updated_at: '2026-12-09T10:00:00Z',
      sets: [],
    });
    const many: Pick<ClientSnapshot, 'plans' | 'workouts'> = {
      plans: snapshot.plans,
      workouts: [
        make('a-antiguo', '2026-11-20', '2026-11-20T10:00:00Z'),
        make('b-tarde', '2026-12-05', '2026-12-05T19:00:00Z'),
        make('c-manana', '2026-12-05', '2026-12-05T08:00:00Z'),
        make('d-reciente', '2026-12-08', '2026-12-08T10:00:00Z'),
        make('e-sin-hora', '2026-12-05', null),
        make('f-medio', '2026-12-01', '2026-12-01T10:00:00Z'),
        make('g-medio2', '2026-12-02', '2026-12-02T10:00:00Z'),
      ],
    };

    seedRecentWorkouts(client, USER, many, FAR_FUTURE());

    const recent = client.getQueryData<readonly PastWorkout[]>(
      recentWorkoutsKey(USER, day?.id ?? ''),
    );
    expect(RECENT_WORKOUTS_LIMIT).toBe(5);
    expect(recent?.map((workout) => workout.id)).toEqual([
      'd-reciente',
      'b-tarde',
      'c-manana',
      'e-sin-hora',
      'g-medio2',
    ]);
  });

  it('un entreno de otro día de la rutina no entra en este', () => {
    const [first, second] = routine?.days ?? [];
    const only: Pick<ClientSnapshot, 'plans' | 'workouts'> = {
      plans: snapshot.plans,
      workouts: snapshot.workouts.filter((workout) => workout.plan_day_id === first?.id),
    };

    seedRecentWorkouts(client, USER, only, FAR_FUTURE());

    expect(client.getQueryData(recentWorkoutsKey(USER, second?.id ?? ''))).toEqual([]);
  });

  it('sin rutina en el snapshot no siembra nada', () => {
    const seeded = seedRecentWorkouts(
      client,
      USER,
      { plans: snapshot.plans.filter((plan) => plan.kind === 'diet'), workouts: snapshot.workouts },
      FAR_FUTURE(),
    );
    expect(seeded).toBe(0);
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });

  it('cuelga de la cuenta: otra cuenta no ve nada de lo sembrado', () => {
    seedRecentWorkouts(client, USER, snapshot, FAR_FUTURE());
    expect(client.getQueryData(recentWorkoutsKey('cli-2', dayWithSets()))).toBeUndefined();
  });

  it('no pisa una consulta leída desde que empezó la petición, y sí lo leído antes', () => {
    const readAfter = Date.now();
    const [first, second] = routine?.days ?? [];
    client.setQueryData(recentWorkoutsKey(USER, first?.id ?? ''), [], {
      updatedAt: readAfter + 1,
    });
    client.setQueryData(recentWorkoutsKey(USER, second?.id ?? ''), [], {
      updatedAt: readAfter - 1,
    });

    const seeded = seedRecentWorkouts(client, USER, snapshot, readAfter);

    expect(seeded).toBe((routine?.days.length ?? 0) - 1);
    expect(client.getQueryData(recentWorkoutsKey(USER, first?.id ?? ''))).toEqual([]);
    const refreshed = client.getQueryData<readonly PastWorkout[]>(
      recentWorkoutsKey(USER, second?.id ?? ''),
    );
    expect(refreshed).toBeDefined();
  });

  it('una lectura hecha justo cuando empezó la petición tampoco se pisa', () => {
    const readAfter = Date.now();
    const target = dayWithSets();
    client.setQueryData(recentWorkoutsKey(USER, target), [], { updatedAt: readAfter });

    seedRecentWorkouts(client, USER, snapshot, readAfter);

    expect(client.getQueryData(recentWorkoutsKey(USER, target))).toEqual([]);
  });
});

describe('prefetchActiveRoutine', () => {
  const PLAN: WorkoutPlan = {
    id: 'routine-1',
    name: 'Rutina',
    startsOn: null,
    publishedOn: '2026-12-01',
    days: [],
  };

  it('lee la rutina con el repositorio (con su ejercicio del catálogo) y la deja en la caché', async () => {
    mockActiveRoutine.mockResolvedValue(PLAN);

    await prefetchActiveRoutine(client, USER);

    expect(mockActiveRoutine).toHaveBeenCalledWith(USER);
    expect(client.getQueryData(activeRoutineKey(USER))).toEqual(PLAN);
  });

  it('sin rutina deja null (no «sin leer»)', async () => {
    mockActiveRoutine.mockResolvedValue(null);

    await prefetchActiveRoutine(client, USER);

    expect(client.getQueryData(activeRoutineKey(USER))).toBeNull();
    expect(client.getQueryState(activeRoutineKey(USER))?.status).toBe('success');
  });

  it('vuelve a leer aunque lo guardado sea reciente (se llama porque la versión cambió)', async () => {
    // Un cliente cuyas consultas nunca caducan: lo guardado está «fresco» y solo una lectura forzada lo cambia.
    const fresh = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity, retry: false } },
    });
    fresh.setQueryData(activeRoutineKey(USER), { ...PLAN, name: 'Vieja' });
    mockActiveRoutine.mockResolvedValue({ ...PLAN, name: 'Nueva' });

    await prefetchActiveRoutine(fresh, USER);

    expect(mockActiveRoutine).toHaveBeenCalledTimes(1);
    expect(fresh.getQueryData<WorkoutPlan>(activeRoutineKey(USER))?.name).toBe('Nueva');
    fresh.clear();
  });

  it("en modo 'if-missing' NO relee si la caché ya tiene la rutina (ni si tiene null: «sin rutina» es un dato)", async () => {
    client.setQueryData(activeRoutineKey(USER), PLAN);
    await prefetchActiveRoutine(client, USER, 'if-missing');
    client.setQueryData(activeRoutineKey(USER), null);
    await prefetchActiveRoutine(client, USER, 'if-missing');

    expect(mockActiveRoutine).not.toHaveBeenCalled();
    expect(client.getQueryData(activeRoutineKey(USER))).toBeNull();
  });

  it("en modo 'if-missing' lee la rutina si la caché no tiene ninguna", async () => {
    mockActiveRoutine.mockResolvedValue(PLAN);

    await prefetchActiveRoutine(client, USER, 'if-missing');

    expect(mockActiveRoutine).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(activeRoutineKey(USER))).toEqual(PLAN);
  });

  it('no reintenta una lectura fallida aunque el cliente lo haga por defecto (no se queda en pausa sin red)', async () => {
    const retrying = new QueryClient({
      defaultOptions: { queries: { retry: 3, retryDelay: 1 } },
    });
    mockActiveRoutine.mockRejectedValue(new Error('sin red'));

    await expect(prefetchActiveRoutine(retrying, USER)).rejects.toThrow('sin red');

    expect(mockActiveRoutine).toHaveBeenCalledTimes(1);
    retrying.clear();
  });

  it('si la lectura falla rechaza y deja lo que había', async () => {
    client.setQueryData(activeRoutineKey(USER), PLAN);
    mockActiveRoutine.mockRejectedValue(new Error('sin red'));

    await expect(prefetchActiveRoutine(client, USER)).rejects.toThrow('sin red');

    expect(client.getQueryData(activeRoutineKey(USER))).toEqual(PLAN);
  });
});
