import { QueryClient } from '@tanstack/react-query';

import snapshotSample from '@contracts/__tests__/fixtures/client-snapshot.json';
import { clientSnapshotSchema, type ClientSnapshot } from '@contracts/sync';

import { AppError } from '@/core/errors';
import { addLogSink, resetLogSinks, type LogRecord } from '@/core/logging';
import { mayHavePendingSyncWrites } from '@/core/offline';
import { todayRepository } from '@/features/today/data/today-repository';
import { mealCompletionsKey } from '@/features/today/hooks/today-keys';
import { todayPlanKey } from '@/features/today/hooks/use-today-plan';
import { routineRepository } from '@/features/workouts/data/routine-repository';
import { activeRoutineKey } from '@/features/workouts/hooks/use-active-routine';
import { bodyMeasurementsRepository } from '@/features/tracking/data/body-measurements-repository';
import { MEASUREMENT_TYPES } from '@/features/tracking/domain/measurements';
import { measurementHistoryKey, weightHistoryKey } from '@/features/tracking/hooks/tracking-keys';
import { workoutSessionsRepository } from '@/features/workouts/data/workout-sessions-repository';
import { recentWorkoutsKey, workoutHistoryKey } from '@/features/workouts/hooks/workout-keys';
import { pendingCheckinKey } from '@/features/checkins/hooks/use-checkins';

import { snapshotRepository } from '../../data/snapshot-repository';
import type { SnapshotMeta } from '../../domain/snapshot';
import { isOfflineError, prefetchSnapshot, snapshotMetaKey } from '../prefetch-snapshot';

jest.mock('../../data/snapshot-repository', () => ({ snapshotRepository: { get: jest.fn() } }));
jest.mock('@/features/today/data/today-repository', () => ({
  todayRepository: { activeDiet: jest.fn() },
}));
jest.mock('@/features/workouts/data/routine-repository', () => ({
  routineRepository: { activeRoutine: jest.fn() },
}));
jest.mock('@/features/workouts/data/workout-sessions-repository', () => ({
  RECENT_WORKOUTS_LIMIT: 5,
  workoutSessionsRepository: { history: jest.fn() },
}));
jest.mock('@/features/tracking/data/body-measurements-repository', () => ({
  bodyMeasurementsRepository: { weightHistory: jest.fn(), measurementHistory: jest.fn() },
}));
jest.mock('@/core/offline', () => ({
  ...jest.requireActual<object>('@/core/offline'),
  mayHavePendingSyncWrites: jest.fn(),
}));

const mockGet = jest.mocked(snapshotRepository.get);
const mockActiveDiet = jest.mocked(todayRepository.activeDiet);
const mockActiveRoutine = jest.mocked(routineRepository.activeRoutine);
const mockPending = jest.mocked(mayHavePendingSyncWrites);
const mockWorkouts = jest.mocked(workoutSessionsRepository.history);
const mockWeight = jest.mocked(bodyMeasurementsRepository.weightHistory);
const mockMeasurements = jest.mocked(bodyMeasurementsRepository.measurementHistory);

const USER = 'cli-1';
const snapshot = clientSnapshotSchema.parse(snapshotSample);
const DIET = snapshot.plans.find((plan) => plan.kind === 'diet');
const ROUTINE = snapshot.plans.find((plan) => plan.kind === 'routine');
// Mediodía LOCAL del 9 de diciembre: la ventana de hoy ± 7 es la del fixture, 2026-12-02 → 2026-12-16, en cualquier zona horaria.
const NOW = new Date(2026, 11, 9, 12, 0, 0).getTime();
const META_KEY = snapshotMetaKey(USER);

const diet = {
  id: DIET?.id ?? '',
  name: 'Dieta',
  startsOn: null,
  publishedOn: '2026-12-01',
  days: [],
};
const routine = {
  id: ROUTINE?.id ?? '',
  name: 'Rutina',
  startsOn: null,
  publishedOn: '2026-12-01',
  days: [],
};

const records: LogRecord[] = [];
let client: QueryClient;

beforeEach(() => {
  // La hora del sistema es la del `NOW` de la prueba: lo sembrado se apunta «ahora» y debe quedar a tiempo respecto a lo que se pide después.
  jest.useFakeTimers({ now: NOW });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  records.length = 0;
  resetLogSinks();
  addLogSink((record) => records.push(record));
  mockGet.mockReset().mockResolvedValue(snapshot);
  mockActiveDiet.mockReset().mockResolvedValue(diet);
  mockActiveRoutine.mockReset().mockResolvedValue(routine);
  mockPending.mockReset().mockResolvedValue(false);
  mockWorkouts.mockReset().mockResolvedValue([]);
  mockWeight.mockReset().mockResolvedValue([]);
  mockMeasurements.mockReset().mockResolvedValue([]);
});

afterEach(() => {
  client.clear();
  resetLogSinks();
  jest.useRealTimers();
});

const run = (options: { isCancelled?: () => boolean } = {}) =>
  prefetchSnapshot(client, USER, { now: () => NOW, ...options });

const meta = () => client.getQueryData<SnapshotMeta>(META_KEY);

/** El snapshot con otra versión (o sin) de un plan. */
function withPlans(plans: ClientSnapshot['plans']): ClientSnapshot {
  return { ...snapshot, plans };
}

describe('prefetchSnapshot · la primera vez', () => {
  it('pide la ventana de hoy ± 7 días del dispositivo', async () => {
    await run();
    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(mockGet).toHaveBeenCalledWith('2026-12-02', '2026-12-16');
  });

  it('lee los dos planes (no hay versión apuntada) y los deja en la caché', async () => {
    const result = await run();

    expect(result).toEqual({
      plans: ['diet', 'routine'],
      days: 15,
      recordsSkipped: false,
      complete: true,
      cancelled: false,
    });
    expect(mockActiveDiet).toHaveBeenCalledWith(USER);
    expect(mockActiveRoutine).toHaveBeenCalledWith(USER);
    expect(client.getQueryData(todayPlanKey(USER))).toEqual(diet);
    expect(client.getQueryData(activeRoutineKey(USER))).toEqual(routine);
  });

  it('siembra las marcas de cada día de la ventana y la «última vez» de cada día de la rutina', async () => {
    await run();

    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-02'))).toEqual([]);
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-08'))).toHaveLength(1);
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-16'))).toEqual([]);
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-01'))).toBeUndefined();
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-17'))).toBeUndefined();
    for (const day of ROUTINE?.days ?? []) {
      expect(client.getQueryData(recentWorkoutsKey(USER, day.id))).toBeDefined();
    }
  });

  it('apunta lo leído: cuándo (con el reloj del dispositivo), qué días y qué versión de cada plan', async () => {
    await run();

    expect(meta()).toEqual({
      fetchedAt: new Date(NOW).toISOString(),
      from: '2026-12-02',
      to: '2026-12-16',
      plans: {
        diet: { id: DIET?.id, version: DIET?.version },
        routine: { id: ROUTINE?.id, version: ROUTINE?.version },
      },
    });
  });

  it('apunta cuándo TERMINÓ de leer, no cuándo empezó', async () => {
    let tick = 0;

    await prefetchSnapshot(client, USER, { now: () => NOW + 1_000 * (tick += 1) });

    expect(mockGet).toHaveBeenCalledWith(expect.any(String), expect.any(String));
    expect(meta()?.fetchedAt).toBe(new Date(NOW + 2_000).toISOString());
  });

  it('siembra los días que dice el snapshot (el servidor puede acotar la ventana), no los pedidos', async () => {
    mockGet.mockResolvedValue({ ...snapshot, from: '2026-12-08', to: '2026-12-09' });

    const result = await run();

    expect(result.days).toBe(2);
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-08'))).toHaveLength(1);
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-09'))).toHaveLength(1);
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-07'))).toBeUndefined();
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-10'))).toBeUndefined();
    expect(meta()).toMatchObject({ from: '2026-12-08', to: '2026-12-09' });
  });

  it('sustituye lo guardado ANTES de pedir el snapshot (la caché en disco de la vez anterior)', async () => {
    client.setQueryData(mealCompletionsKey(USER, '2026-12-08'), [], { updatedAt: NOW - 1_000 });

    await run();

    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-08'))).toHaveLength(1);
  });

  it('la «última vez» de cada día de la rutina: sustituye lo anterior a pedir y respeta lo leído después', async () => {
    const [first, second] = ROUTINE?.days ?? [];
    client.setQueryData(recentWorkoutsKey(USER, first?.id ?? ''), ['viejo'], {
      updatedAt: NOW - 1_000,
    });
    client.setQueryData(recentWorkoutsKey(USER, second?.id ?? ''), ['nuevo'], {
      updatedAt: NOW + 1_000,
    });

    await run();

    expect(client.getQueryData(recentWorkoutsKey(USER, first?.id ?? ''))).not.toEqual(['viejo']);
    expect(client.getQueryData(recentWorkoutsKey(USER, second?.id ?? ''))).toEqual(['nuevo']);
  });

  it('siembra el check-in pendiente del snapshot, con sus preguntas', async () => {
    await run();

    const seeded = client.getQueryData<{ id: string; questions: unknown[] } | null>(
      pendingCheckinKey(USER),
    );
    expect(seeded?.id).toBe(snapshot.checkin?.id);
    expect(seeded?.questions).toHaveLength(snapshot.checkin?.questions.length ?? -1);
  });

  it('un snapshot sin check-in pendiente siembra «ninguno» y sustituye lo guardado antes', async () => {
    mockGet.mockResolvedValue({ ...snapshot, checkin: null });
    client.setQueryData(pendingCheckinKey(USER), { id: 'viejo' }, { updatedAt: NOW - 1_000 });

    await run();

    expect(client.getQueryData(pendingCheckinKey(USER))).toBeNull();
  });

  it('no pisa un check-in leído después de empezar a pedir el snapshot', async () => {
    const newer = { id: 'nuevo', questions: [] };
    client.setQueryData(pendingCheckinKey(USER), newer, { updatedAt: NOW + 1 });

    await run();

    expect(client.getQueryData(pendingCheckinKey(USER))).toBe(newer);
  });

  it('un check-in que no se entiende no rompe la lectura: el resto se siembra y el fallo se registra', async () => {
    mockGet.mockResolvedValue({
      ...snapshot,
      checkin: snapshot.checkin && {
        ...snapshot.checkin,
        questions: [{ ...snapshot.checkin.questions[1], config: { min: 'treinta' } }] as never,
      },
    });

    const result = await run();

    expect(result.complete).toBe(true);
    expect(client.getQueryData(pendingCheckinKey(USER))).toBeUndefined();
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-08'))).toHaveLength(1);
    expect(records.map((record) => record.event)).toContain('checkins.seed_failed');
  });

  it('todo cuelga de la cuenta: otra cuenta no ve nada', async () => {
    await run();
    const other = client
      .getQueryCache()
      .getAll()
      .filter((query) => query.queryKey[1] !== USER);
    expect(other).toEqual([]);
  });
});

describe('prefetchSnapshot · la versión del plan', () => {
  const settled = async () => {
    await run();
    mockActiveDiet.mockClear();
    mockActiveRoutine.mockClear();
    mockGet.mockClear();
  };

  it('con las mismas versiones no vuelve a leer ningún plan, pero sí refresca las marcas y lo apuntado', async () => {
    await settled();
    client.setQueryData(mealCompletionsKey(USER, '2026-12-08'), []);

    const result = await prefetchSnapshot(client, USER, { now: () => NOW + 5_000 });

    expect(result.plans).toEqual([]);
    expect(result.complete).toBe(true);
    expect(mockActiveDiet).not.toHaveBeenCalled();
    expect(mockActiveRoutine).not.toHaveBeenCalled();
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-08'))).toHaveLength(1);
    expect(meta()?.fetchedAt).toBe(new Date(NOW + 5_000).toISOString());
  });

  it('con la misma versión pero SIN el plan en la caché (volcado recortado) lo lee igualmente', async () => {
    await settled();
    client.removeQueries({ queryKey: todayPlanKey(USER) });
    client.removeQueries({ queryKey: activeRoutineKey(USER) });

    const result = await run();

    expect(result.plans).toEqual([]);
    expect(result.complete).toBe(true);
    expect(mockActiveDiet).toHaveBeenCalledTimes(1);
    expect(mockActiveRoutine).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(todayPlanKey(USER))).toEqual(diet);
    expect(client.getQueryData(activeRoutineKey(USER))).toEqual(routine);
  });

  it('con la misma versión, un plan que no se pudo leer sin red deja el apunte sin escribir', async () => {
    await settled();
    client.removeQueries({ queryKey: todayPlanKey(USER) });
    const before = meta();
    mockActiveDiet.mockRejectedValue(new AppError('network'));

    const result = await prefetchSnapshot(client, USER, { now: () => NOW + 9_000 });

    expect(result.complete).toBe(false);
    expect(meta()).toBe(before);
  });

  it('una versión nueva de la dieta relee SOLO la dieta y apunta la nueva', async () => {
    await settled();
    mockGet.mockResolvedValue(
      withPlans(
        snapshot.plans.map((plan) =>
          plan.kind === 'diet' ? { ...plan, version: plan.version + 1 } : plan,
        ),
      ),
    );
    mockActiveDiet.mockResolvedValue({ ...diet, name: 'Dieta 2' });

    const result = await run();

    expect(result.plans).toEqual(['diet']);
    expect(mockActiveDiet).toHaveBeenCalledTimes(1);
    expect(mockActiveRoutine).not.toHaveBeenCalled();
    expect(client.getQueryData<{ name: string }>(todayPlanKey(USER))?.name).toBe('Dieta 2');
    expect(meta()?.plans.diet?.version).toBe((DIET?.version ?? 0) + 1);
  });

  it('una versión nueva de la rutina relee SOLO la rutina', async () => {
    await settled();
    mockGet.mockResolvedValue(
      withPlans(
        snapshot.plans.map((plan) =>
          plan.kind === 'routine' ? { ...plan, version: plan.version + 1 } : plan,
        ),
      ),
    );

    const result = await run();

    expect(result.plans).toEqual(['routine']);
    expect(mockActiveRoutine).toHaveBeenCalledTimes(1);
    expect(mockActiveDiet).not.toHaveBeenCalled();
  });

  it('un plan publicado de nuevo con otro id se relee aunque la versión sea la misma', async () => {
    await settled();
    mockGet.mockResolvedValue(
      withPlans(
        snapshot.plans.map((plan) => (plan.kind === 'diet' ? { ...plan, id: 'otro-id' } : plan)),
      ),
    );

    const result = await run();

    expect(result.plans).toEqual(['diet']);
  });

  it('un plan que desaparece pasa a null en la caché y se apunta como «sin plan»', async () => {
    await settled();
    mockGet.mockResolvedValue(withPlans(snapshot.plans.filter((plan) => plan.kind !== 'routine')));
    mockActiveRoutine.mockResolvedValue(null);

    const result = await run();

    expect(result.plans).toEqual(['routine']);
    expect(client.getQueryData(activeRoutineKey(USER))).toBeNull();
    expect(meta()?.plans.routine).toBeNull();
  });

  it('sin ningún plan, la primera vez deja null en las dos cachés (sin red enseñarán «sin plan», no un fallo)', async () => {
    mockGet.mockResolvedValue(withPlans([]));
    mockActiveDiet.mockResolvedValue(null);
    mockActiveRoutine.mockResolvedValue(null);

    await run();

    expect(client.getQueryData(todayPlanKey(USER))).toBeNull();
    expect(client.getQueryData(activeRoutineKey(USER))).toBeNull();
    expect(meta()?.plans).toEqual({ diet: null, routine: null });
  });

  it('lo apuntado que no se entiende (otro formato, disco dañado) cuenta como «no hay nada apuntado»', async () => {
    client.setQueryData(META_KEY, { fetchedAt: 5, plans: 'roto' });

    const result = await run();

    expect(result.plans).toEqual(['diet', 'routine']);
    expect(meta()?.plans.diet?.id).toBe(DIET?.id);
  });
});

describe('prefetchSnapshot · el historial de «Progreso»', () => {
  it('si nunca se ha leído, lo deja en la caché: la pestaña se abre sin red', async () => {
    await run();

    expect(client.getQueryData(workoutHistoryKey(USER))).toEqual([]);
    expect(client.getQueryData(weightHistoryKey(USER))).toEqual([]);
    for (const type of MEASUREMENT_TYPES) {
      expect(client.getQueryData(measurementHistoryKey(USER, type))).toEqual([]);
      expect(mockMeasurements).toHaveBeenCalledWith(USER, type);
    }
    expect(mockWorkouts).toHaveBeenCalledWith(USER);
    expect(mockWeight).toHaveBeenCalledWith(USER);
  });

  it('si ya está, no lo vuelve a pedir', async () => {
    await run();
    await run();

    expect(mockWorkouts).toHaveBeenCalledTimes(1);
    expect(mockWeight).toHaveBeenCalledTimes(1);
    expect(mockMeasurements).toHaveBeenCalledTimes(MEASUREMENT_TYPES.length);
  });

  it('con algo sin enviar no lo lee: el servidor aún no lo tiene y la lista saldría sin ello', async () => {
    mockPending.mockResolvedValue(true);
    await run();

    expect(mockWorkouts).not.toHaveBeenCalled();
    expect(mockWeight).not.toHaveBeenCalled();
  });

  it('si una lectura falla, las demás se quedan, la lectura del snapshot vale y se registra', async () => {
    mockWorkouts.mockRejectedValue(new AppError('server'));

    expect((await run()).complete).toBe(true);
    expect(client.getQueryData(weightHistoryKey(USER))).toEqual([]);
    expect(records.map((record) => record.event)).toEqual(['snapshot.history_failed']);
  });

  it('un fallo por falta de red no se registra: es lo normal sin conexión', async () => {
    mockWeight.mockRejectedValue(new AppError('network'));

    expect((await run()).complete).toBe(true);
    expect(records).toEqual([]);
  });
});

describe('prefetchSnapshot · escrituras sin enviar', () => {
  it('con escrituras sin enviar NO siembra los registros (pisaría lo local), pero sí lee los planes y apunta', async () => {
    mockPending.mockResolvedValue(true);

    const result = await run();

    expect(result).toEqual({
      plans: ['diet', 'routine'],
      days: 0,
      recordsSkipped: true,
      complete: true,
      cancelled: false,
    });
    expect(mockPending).toHaveBeenCalledWith(USER);
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-08'))).toBeUndefined();
    for (const day of ROUTINE?.days ?? []) {
      expect(client.getQueryData(recentWorkoutsKey(USER, day.id))).toBeUndefined();
    }
    expect(client.getQueryData(pendingCheckinKey(USER))).toBeUndefined();
    expect(client.getQueryData(todayPlanKey(USER))).toEqual(diet);
    expect(meta()).toBeDefined();
  });

  it('lo local pendiente se conserva tal cual', async () => {
    mockPending.mockResolvedValue(true);
    const optimistic = [{ id: 'local-1', mealId: 'm', status: 'done' }];
    client.setQueryData(mealCompletionsKey(USER, '2026-12-08'), optimistic);

    await run();

    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-08'))).toBe(optimistic);
  });

  it('no pisa una consulta leída después de empezar a pedir el snapshot', async () => {
    const newer = [{ id: 'nueva', mealId: 'm', status: 'done' }];
    client.setQueryData(mealCompletionsKey(USER, '2026-12-08'), newer, { updatedAt: NOW + 1 });

    await run();

    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-08'))).toBe(newer);
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-09'))).toHaveLength(1);
  });
});

describe('prefetchSnapshot · fallos', () => {
  it('si el snapshot falla (sin red) lanza el error y no toca la caché', async () => {
    mockGet.mockRejectedValue(new AppError('network'));

    await expect(run()).rejects.toMatchObject({ code: 'network' });

    expect(client.getQueryCache().getAll()).toEqual([]);
    expect(mockActiveDiet).not.toHaveBeenCalled();
    expect(mockPending).toHaveBeenCalledTimes(1);
  });

  it('si falla la lectura de un plan: siembra los registros, deja el otro plan, NO apunta (se repite la próxima vez) y lo registra', async () => {
    mockActiveRoutine.mockRejectedValue(new AppError('server'));

    const result = await run();

    expect(result.complete).toBe(false);
    expect(result.days).toBe(15);
    expect(client.getQueryData(todayPlanKey(USER))).toEqual(diet);
    expect(client.getQueryData(activeRoutineKey(USER))).toBeUndefined();
    expect(meta()).toBeUndefined();
    expect(records.map((record) => [record.level, record.event])).toEqual([
      ['warn', 'snapshot.plan_failed'],
    ]);
    expect(records[0]?.fields).toMatchObject({ name: 'routine', code: 'server' });
  });

  it('si la lectura del plan falla por falta de red lo registra a nivel debug, sin aviso', async () => {
    mockActiveDiet.mockRejectedValue(new AppError('network'));

    const result = await run();

    expect(result.complete).toBe(false);
    expect(records.map((record) => [record.level, record.event])).toEqual([
      ['debug', 'snapshot.plan_offline'],
    ]);
  });

  it('en el siguiente intento repite lo que faltó', async () => {
    mockActiveRoutine.mockRejectedValueOnce(new AppError('server'));
    await run();
    mockActiveDiet.mockClear();
    mockActiveRoutine.mockClear();

    const retry = await run();

    expect(retry.complete).toBe(true);
    expect(retry.plans).toEqual(['diet', 'routine']);
    expect(client.getQueryData(activeRoutineKey(USER))).toEqual(routine);
  });

  it('con una fecha del dispositivo que no existe no pide nada', async () => {
    const result = await prefetchSnapshot(client, USER, { now: () => Number.NaN });

    expect(mockGet).not.toHaveBeenCalled();
    expect(result).toMatchObject({ complete: false, cancelled: false, days: 0, plans: [] });
  });
});

describe('prefetchSnapshot · la cuenta se va mientras tanto', () => {
  /** `isCancelled` que dice «se fue» a partir de su llamada número `from`: cada una cae tras una espera distinta. */
  const cancelFrom = (from: number) => {
    let calls = 0;
    return () => (calls += 1) >= from;
  };

  it('si se fue mientras se miraba la cola antes de pedir, no se pide nada', async () => {
    const result = await run({ isCancelled: cancelFrom(1) });

    expect(result.cancelled).toBe(true);
    expect(mockGet).not.toHaveBeenCalled();
    expect(client.getQueryCache().getAll()).toEqual([]);
  });

  it('si se fue mientras llegaba el snapshot no se toca nada', async () => {
    const result = await run({ isCancelled: cancelFrom(2) });

    expect(result.cancelled).toBe(true);
    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(client.getQueryCache().getAll()).toEqual([]);
    expect(mockActiveDiet).not.toHaveBeenCalled();
  });

  it('si se fue mientras se leían los planes no se mira la cola otra vez ni se siembra ni se apunta', async () => {
    const result = await run({ isCancelled: cancelFrom(3) });

    expect(result.cancelled).toBe(true);
    expect(mockPending).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-08'))).toBeUndefined();
    expect(meta()).toBeUndefined();
  });

  it('si se fue mientras se miraba la cola después, no se siembra ni se apunta', async () => {
    const result = await run({ isCancelled: cancelFrom(4) });

    expect(result.cancelled).toBe(true);
    expect(mockPending).toHaveBeenCalledTimes(2);
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-08'))).toBeUndefined();
    expect(meta()).toBeUndefined();
  });
});

describe('prefetchSnapshot · la cola, antes y después de pedir', () => {
  it('mira la cola ANTES de pedir el snapshot', async () => {
    await run();

    expect(mockPending).toHaveBeenCalledTimes(2);
    expect(mockPending.mock.invocationCallOrder[0]).toBeLessThan(
      mockGet.mock.invocationCallOrder[0] ?? 0,
    );
    expect(mockPending.mock.invocationCallOrder[1]).toBeGreaterThan(
      mockGet.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('con algo sin enviar ANTES de pedir no siembra registros aunque después ya no quede nada', async () => {
    mockPending.mockResolvedValueOnce(true).mockResolvedValue(false);

    const result = await run();

    expect(result).toMatchObject({ recordsSkipped: true, days: 0, complete: true });
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-08'))).toBeUndefined();
    expect(client.getQueryData(todayPlanKey(USER))).toEqual(diet);
  });

  it('con algo sin enviar solo DESPUÉS de recibir tampoco siembra', async () => {
    mockPending.mockResolvedValueOnce(false).mockResolvedValue(true);

    const result = await run();

    expect(result).toMatchObject({ recordsSkipped: true, days: 0 });
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-08'))).toBeUndefined();
  });

  it('con la cola vacía antes y después siembra', async () => {
    const result = await run();

    expect(result).toMatchObject({ recordsSkipped: false, days: 15 });
  });
});

describe('isOfflineError', () => {
  it('solo los AppError de red', () => {
    expect(isOfflineError(new AppError('network'))).toBe(true);
    expect(isOfflineError(new AppError('server'))).toBe(false);
    expect(isOfflineError(new Error('network'))).toBe(false);
    expect(isOfflineError(null)).toBe(false);
  });
});
