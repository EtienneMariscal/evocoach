import { QueryClient } from '@tanstack/react-query';

import snapshotSample from '@contracts/__tests__/fixtures/client-snapshot.json';
import { clientSnapshotSchema } from '@contracts/sync';

import { todayRepository } from '../../data/today-repository';
import type { TodayPlan } from '../../domain/today-plan';
import { prefetchTodayPlan, seedMealCompletions } from '../seed-snapshot';
import { mealCompletionsKey } from '../today-keys';
import { todayPlanKey } from '../use-today-plan';

jest.mock('../../data/today-repository', () => ({ todayRepository: { activeDiet: jest.fn() } }));

const mockActiveDiet = jest.mocked(todayRepository.activeDiet);

const USER = 'cli-1';
const snapshot = clientSnapshotSchema.parse(snapshotSample);
const [FIRST, SECOND] = snapshot.meal_completions;
const DAYS = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'];

let client: QueryClient;

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mockActiveDiet.mockReset();
});

afterEach(() => {
  client.clear();
});

describe('seedMealCompletions', () => {
  it('pone en la caché de cada día de la ventana lo marcado, y una lista vacía en los días sin marcas', () => {
    const seeded = seedMealCompletions(client, USER, snapshot, DAYS, Date.now() + 10_000);

    expect(seeded).toBe(4);
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-07'))).toEqual([]);
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-08'))).toEqual([
      { id: FIRST?.id, mealId: FIRST?.meal_id, status: 'done' },
    ]);
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-09'))).toEqual([
      { id: SECOND?.id, mealId: SECOND?.meal_id, status: 'done' },
    ]);
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-10'))).toEqual([]);
  });

  it('solo siembra los días que se le dan y deja fuera las marcas de otros días', () => {
    const seeded = seedMealCompletions(client, USER, snapshot, ['2026-12-08'], Date.now() + 10_000);

    expect(seeded).toBe(1);
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-08'))).toHaveLength(1);
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-09'))).toBeUndefined();
  });

  it('cuelga de la cuenta: otra cuenta no ve nada de lo sembrado', () => {
    seedMealCompletions(client, USER, snapshot, DAYS, Date.now() + 10_000);
    expect(client.getQueryData(mealCompletionsKey('cli-2', '2026-12-08'))).toBeUndefined();
  });

  it('no pisa una consulta leída después de empezar a pedir el snapshot', () => {
    const readAfter = Date.now();
    client.setQueryData(mealCompletionsKey(USER, '2026-12-08'), [], { updatedAt: readAfter + 5 });

    const seeded = seedMealCompletions(client, USER, snapshot, DAYS, readAfter);

    expect(seeded).toBe(3);
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-08'))).toEqual([]);
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-09'))).toHaveLength(1);
  });

  it('una lectura hecha justo cuando empezó la petición tampoco se pisa', () => {
    const readAfter = Date.now();
    client.setQueryData(mealCompletionsKey(USER, '2026-12-08'), [], { updatedAt: readAfter });

    seedMealCompletions(client, USER, snapshot, ['2026-12-08'], readAfter);

    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-08'))).toEqual([]);
  });

  it('sí sustituye lo leído ANTES de pedir el snapshot', () => {
    const readAfter = Date.now();
    client.setQueryData(mealCompletionsKey(USER, '2026-12-08'), [], { updatedAt: readAfter - 1 });

    seedMealCompletions(client, USER, snapshot, ['2026-12-08'], readAfter);

    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-08'))).toHaveLength(1);
  });

  it('un snapshot sin marcas deja una lista vacía en cada día', () => {
    const seeded = seedMealCompletions(
      client,
      USER,
      { meal_completions: [] },
      ['2026-12-08'],
      Date.now() + 10_000,
    );
    expect(seeded).toBe(1);
    expect(client.getQueryData(mealCompletionsKey(USER, '2026-12-08'))).toEqual([]);
  });
});

describe('prefetchTodayPlan', () => {
  const PLAN: TodayPlan = {
    id: 'plan-1',
    name: 'Dieta',
    startsOn: null,
    publishedOn: '2026-12-01',
    days: [],
  };

  it('lee la dieta con el repositorio y la deja en la caché de «Hoy»', async () => {
    mockActiveDiet.mockResolvedValue(PLAN);

    await prefetchTodayPlan(client, USER);

    expect(mockActiveDiet).toHaveBeenCalledWith(USER);
    expect(client.getQueryData(todayPlanKey(USER))).toEqual(PLAN);
  });

  it('sin dieta deja null (no «sin leer»): sin red, «Hoy» enseña que no hay plan en vez de un fallo', async () => {
    mockActiveDiet.mockResolvedValue(null);

    await prefetchTodayPlan(client, USER);

    expect(client.getQueryData(todayPlanKey(USER))).toBeNull();
    expect(client.getQueryState(todayPlanKey(USER))?.status).toBe('success');
  });

  it('vuelve a leer aunque lo guardado sea reciente (se llama porque la versión cambió)', async () => {
    // Un cliente cuyas consultas nunca caducan: lo guardado está «fresco» y solo una lectura forzada lo cambia.
    const fresh = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity, retry: false } },
    });
    fresh.setQueryData(todayPlanKey(USER), { ...PLAN, name: 'Vieja' });
    mockActiveDiet.mockResolvedValue({ ...PLAN, name: 'Nueva' });

    await prefetchTodayPlan(fresh, USER);

    expect(mockActiveDiet).toHaveBeenCalledTimes(1);
    expect(fresh.getQueryData<TodayPlan>(todayPlanKey(USER))?.name).toBe('Nueva');
    fresh.clear();
  });

  it("en modo 'if-missing' NO relee si la caché ya tiene la dieta (ni si tiene null: «sin dieta» es un dato)", async () => {
    client.setQueryData(todayPlanKey(USER), PLAN);
    await prefetchTodayPlan(client, USER, 'if-missing');
    client.setQueryData(todayPlanKey(USER), null);
    await prefetchTodayPlan(client, USER, 'if-missing');

    expect(mockActiveDiet).not.toHaveBeenCalled();
    expect(client.getQueryData(todayPlanKey(USER))).toBeNull();
  });

  it("en modo 'if-missing' lee la dieta si la caché no tiene ninguna", async () => {
    mockActiveDiet.mockResolvedValue(PLAN);

    await prefetchTodayPlan(client, USER, 'if-missing');

    expect(mockActiveDiet).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(todayPlanKey(USER))).toEqual(PLAN);
  });

  it('no reintenta una lectura fallida aunque el cliente lo haga por defecto (no se queda en pausa sin red)', async () => {
    const retrying = new QueryClient({
      defaultOptions: { queries: { retry: 3, retryDelay: 1 } },
    });
    mockActiveDiet.mockRejectedValue(new Error('sin red'));

    await expect(prefetchTodayPlan(retrying, USER)).rejects.toThrow('sin red');

    expect(mockActiveDiet).toHaveBeenCalledTimes(1);
    retrying.clear();
  });

  it('si la lectura falla rechaza y deja lo que había', async () => {
    client.setQueryData(todayPlanKey(USER), PLAN);
    mockActiveDiet.mockRejectedValue(new Error('sin red'));

    await expect(prefetchTodayPlan(client, USER)).rejects.toThrow('sin red');

    expect(client.getQueryData(todayPlanKey(USER))).toEqual(PLAN);
  });
});
