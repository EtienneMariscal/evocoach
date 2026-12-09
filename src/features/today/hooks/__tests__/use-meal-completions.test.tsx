import type { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError } from '@/core/errors';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { uuidv7 } from '@/core/utils/uuid';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';

import { mealCompletionsRepository } from '../../data/meal-completions-repository';
import {
  withCompletion,
  withoutCompletion,
  type MealCompletion,
  type MealMark,
} from '../../domain/meal-completions';
import {
  allMealCompletionsKey,
  mealCompletionsKey,
  mealMarksCovering,
  mealMarksKey,
  setMealDoneKey,
} from '../today-keys';
import { useMealCompletions, useMealMarks, useSetMealDone } from '../use-meal-completions';

jest.mock('../../data/meal-completions-repository', () => ({
  mealCompletionsRepository: {
    forDate: jest.fn(),
    forPeriod: jest.fn(),
    markDone: jest.fn(),
    unmark: jest.fn(),
  },
}));
jest.mock('@/core/utils/uuid', () => ({ uuidv7: jest.fn() }));

const repo = jest.mocked(mealCompletionsRepository);
const newId = jest.mocked(uuidv7);

const DAY = '2026-12-07';
const KEY = mealCompletionsKey('cli-1', DAY);

const done = (id: string, mealId: string): MealCompletion => ({ id, mealId, status: 'done' });

let client: QueryClient;
let server: readonly MealCompletion[];

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryTestProvider client={client}>{children}</QueryTestProvider>
);

function deferred() {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** El «servidor»: guarda lo que se le escribe y lo devuelve al releer, para comprobar el estado final y no solo las llamadas. */
function useFakeServer() {
  repo.forDate.mockImplementation(() => Promise.resolve(server));
  repo.markDone.mockImplementation((input) => {
    server = withCompletion(server, { id: input.id, mealId: input.mealId, status: 'done' });
    return Promise.resolve();
  });
  repo.unmark.mockImplementation((input) => {
    server = withoutCompletion(server, input.mealId);
    return Promise.resolve();
  });
}

/** La PRÓXIMA escritura de «hecha» espera a `gate` (y falla si `gate` se rechaza); al soltarla se aplica al servidor. */
function holdNextMarkDone(gate: Promise<void>) {
  repo.markDone.mockImplementationOnce(async (input) => {
    await gate;
    server = withCompletion(server, { id: input.id, mealId: input.mealId, status: 'done' });
  });
}

/** Lo mismo para el borrado. */
function holdNextUnmark(gate: Promise<void>) {
  repo.unmark.mockImplementationOnce(async (input) => {
    await gate;
    server = withoutCompletion(server, input.mealId);
  });
}

/**
 * Congela las lecturas: lo que se relee nunca llega. Sin esto, la relectura que hace el hook al terminar devuelve el estado del
 * «servidor» y tapa una reversión mal hecha: con las lecturas congeladas la caché solo refleja lo optimista y lo deshecho.
 */
function freezeReads() {
  repo.forDate.mockImplementation(() => new Promise<readonly MealCompletion[]>(() => undefined));
}

async function setup(initial: readonly MealCompletion[] = []) {
  server = initial;
  const rendered = await renderHook(
    () => ({ completions: useMealCompletions(DAY), setDone: useSetMealDone() }),
    { wrapper },
  );
  await waitFor(() => {
    expect(rendered.result.current.completions.data).toEqual(initial);
  });
  repo.forDate.mockClear();
  return rendered;
}

const cached = () => client.getQueryData<readonly MealCompletion[]>(KEY);

beforeEach(() => {
  client = createTestQueryClient();
  jest.resetAllMocks();
  useFakeServer();
  let counter = 0;
  newId.mockImplementation(() => `uuid-${(counter += 1)}`);
  useSessionStore.setState(LOADING_SESSION);
  useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
  useToastStore.setState({ toast: null });
});

describe('las claves de las marcas', () => {
  it('llevan la cuenta y el día: dos cuentas o dos días no comparten la consulta', () => {
    expect(mealCompletionsKey('cli-1', DAY)).toEqual(['today', 'cli-1', 'meal-completions', DAY]);
    expect(mealCompletionsKey('cli-1', DAY)).not.toEqual(mealCompletionsKey('cli-2', DAY));
    expect(mealCompletionsKey('cli-1', DAY)).not.toEqual(mealCompletionsKey('cli-1', '2026-12-08'));
  });

  it('mealMarksCovering solo alcanza los periodos de ESA cuenta con datos cuyo rango incluye el día (extremos incluidos)', () => {
    const covers = (userId: string, from: string, to: string, data: unknown, day = DAY) => {
      const { queryKey, predicate } = mealMarksCovering('cli-1', day);
      const key = mealMarksKey(userId, from, to);
      return (
        key.slice(0, queryKey?.length ?? 0).join('|') === queryKey?.join('|') &&
        predicate?.({ queryKey: key, state: { data } } as never) === true
      );
    };

    expect(covers('cli-1', '2026-12-01', '2026-12-08', [])).toBe(true);
    expect(covers('cli-1', DAY, DAY, [])).toBe(true);
    expect(covers('cli-1', '2026-12-08', '2026-12-14', [])).toBe(false);
    expect(covers('cli-1', '2026-11-01', '2026-12-06', [])).toBe(false);
    // Una consulta que aún no tiene datos no se toca (cancelarla la dejaría sin ellos), y la de otra cuenta tampoco.
    expect(covers('cli-1', '2026-12-01', '2026-12-08', undefined)).toBe(false);
    expect(covers('cli-2', '2026-12-01', '2026-12-08', [])).toBe(false);
  });

  it('la de «todos los días» es el prefijo de la de un día, y la de la escritura es aparte', () => {
    expect(allMealCompletionsKey('cli-1')).toEqual(['today', 'cli-1', 'meal-completions']);
    expect(mealCompletionsKey('cli-1', DAY).slice(0, 3)).toEqual(allMealCompletionsKey('cli-1'));
    expect(setMealDoneKey('cli-1')).toEqual(['today', 'cli-1', 'set-meal-done']);
  });
});

describe('useMealCompletions', () => {
  it('sin sesión no consulta nada', async () => {
    useSessionStore.getState().applySession(null);

    const { result } = await renderHook(() => useMealCompletions(DAY), { wrapper });

    expect(result.current.data).toBeUndefined();
    expect(repo.forDate).not.toHaveBeenCalled();
  });

  it('pide lo marcado de ESA cuenta en ESE día y lo devuelve', async () => {
    server = [done('c-1', 'm-1')];

    const { result } = await renderHook(() => useMealCompletions(DAY), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toEqual([done('c-1', 'm-1')]);
    });
    expect(repo.forDate).toHaveBeenCalledTimes(1);
    expect(repo.forDate).toHaveBeenCalledWith('cli-1', DAY);
    expect(client.getQueryData(KEY)).toEqual([done('c-1', 'm-1')]);
  });
});

describe('useSetMealDone · marcar', () => {
  it('cambia la casilla al tocar, sin esperar al servidor, y escribe con un id nuevo', async () => {
    const write = deferred();
    holdNextMarkDone(write.promise);
    const { result } = await setup();
    const before = Date.now();

    await act(async () => {
      result.current.setDone({ mealId: 'm-1', localDate: DAY, done: true });
    });

    // La escritura aún no ha terminado, y la casilla ya está marcada.
    await waitFor(() => {
      expect(cached()).toEqual([done('uuid-1', 'm-1')]);
    });
    expect(repo.markDone).toHaveBeenCalledTimes(1);
    const input = repo.markDone.mock.calls[0]?.[0];
    expect(input).toEqual({
      id: 'uuid-1',
      clientId: 'cli-1',
      mealId: 'm-1',
      localDate: DAY,
      clientUpdatedAt: expect.stringMatching(
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
      ) as string,
    });
    const at = Date.parse(input?.clientUpdatedAt ?? '');
    expect(at).toBeGreaterThanOrEqual(before);
    expect(at).toBeLessThanOrEqual(Date.now());
    write.resolve();
    await waitFor(() => {
      expect(client.isMutating()).toBe(0);
    });
    // Guardar en la cola no relee: el servidor aún no tiene la marca y pisaría la casilla (se relee al vaciarse la cola, `SyncHost`).
    expect(repo.forDate).not.toHaveBeenCalled();
    expect(cached()).toEqual([done('uuid-1', 'm-1')]);
  });

  it('reutiliza el id de la marca que ya había (p. ej. una omitida) en vez de crear otra fila', async () => {
    const { result } = await setup([{ id: 'c-9', mealId: 'm-1', status: 'skipped' }]);

    await act(async () => {
      result.current.setDone({ mealId: 'm-1', localDate: DAY, done: true });
    });

    await waitFor(() => {
      expect(repo.markDone).toHaveBeenCalledTimes(1);
    });
    expect(repo.markDone.mock.calls[0]?.[0]).toMatchObject({ id: 'c-9' });
    expect(newId).not.toHaveBeenCalled();
    expect(cached()).toEqual([done('c-9', 'm-1')]);
  });

  it('con otras comidas ya marcadas añade la nueva sin tocar las demás', async () => {
    const { result } = await setup([done('c-1', 'm-1')]);

    await act(async () => {
      result.current.setDone({ mealId: 'm-2', localDate: DAY, done: true });
    });

    await waitFor(() => {
      expect(cached()).toEqual([done('c-1', 'm-1'), done('uuid-1', 'm-2')]);
    });
  });
});

describe('useSetMealDone · desmarcar', () => {
  it('quita la marca al tocar y guarda un borrado por la clave natural (comida y día)', async () => {
    const write = deferred();
    holdNextUnmark(write.promise);
    const { result } = await setup([done('c-1', 'm-1'), done('c-2', 'm-2')]);

    await act(async () => {
      result.current.setDone({ mealId: 'm-1', localDate: DAY, done: false });
    });

    await waitFor(() => {
      expect(cached()).toEqual([done('c-2', 'm-2')]);
    });
    expect(repo.unmark).toHaveBeenCalledTimes(1);
    expect(repo.unmark).toHaveBeenCalledWith({
      clientId: 'cli-1',
      mealId: 'm-1',
      localDate: DAY,
      clientUpdatedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) as string,
    });
    expect(repo.markDone).not.toHaveBeenCalled();
    write.resolve();
    await waitFor(() => {
      expect(client.isMutating()).toBe(0);
    });
    expect(repo.forDate).not.toHaveBeenCalled();
  });

  it('desmarcar una comida que no tiene marca no hace nada', async () => {
    const { result } = await setup([done('c-2', 'm-2')]);

    await act(async () => {
      result.current.setDone({ mealId: 'm-1', localDate: DAY, done: false });
    });

    expect(repo.unmark).not.toHaveBeenCalled();
    expect(repo.markDone).not.toHaveBeenCalled();
    expect(cached()).toEqual([done('c-2', 'm-2')]);
  });
});

describe('useSetMealDone · cuándo no hace nada', () => {
  it('sin sesión no escribe', async () => {
    const { result } = await setup();
    await act(async () => {
      useSessionStore.getState().applySession(null);
    });

    await act(async () => {
      result.current.setDone({ mealId: 'm-1', localDate: DAY, done: true });
    });

    expect(repo.markDone).not.toHaveBeenCalled();
  });

  it('sin lo marcado del día leído no escribe (se duplicaría o se pisaría)', async () => {
    const { result } = await renderHook(() => useSetMealDone(), { wrapper });

    await act(async () => {
      result.current({ mealId: 'm-1', localDate: DAY, done: true });
    });

    expect(repo.markDone).not.toHaveBeenCalled();
    expect(client.getQueryData(KEY)).toBeUndefined();
  });

  it('lo marcado de OTRO día no vale para este', async () => {
    const { result } = await setup();

    await act(async () => {
      result.current.setDone({
        mealId: 'm-1',
        localDate: '2026-12-08',
        done: true,
      });
    });

    expect(repo.markDone).not.toHaveBeenCalled();
  });
});

describe('useSetMealDone · si falla', () => {
  it('deshace SOLO esa comida y deja las demás, también las marcadas mientras tanto', async () => {
    const failing = deferred();
    holdNextMarkDone(failing.promise);
    const { result } = await setup([done('c-1', 'm-1')]);
    freezeReads();

    await act(async () => {
      result.current.setDone({ mealId: 'm-2', localDate: DAY, done: true });
      result.current.setDone({ mealId: 'm-3', localDate: DAY, done: true });
    });
    await waitFor(() => {
      expect(cached()).toEqual([done('c-1', 'm-1'), done('uuid-1', 'm-2'), done('uuid-2', 'm-3')]);
    });

    failing.reject(new AppError('network'));

    // La segunda comida no ha llegado a escribirse hasta que la primera termina; al fallar la primera se deshace solo ella.
    await waitFor(() => {
      expect(useToastStore.getState().toast).not.toBeNull();
    });
    await waitFor(() => {
      expect(server).toEqual([done('c-1', 'm-1'), done('uuid-2', 'm-3')]);
    });
    expect(cached()).toEqual([done('c-1', 'm-1'), done('uuid-2', 'm-3')]);
  });

  it('si falla un desmarcado, la marca vuelve (sin esperar a releer)', async () => {
    repo.unmark.mockRejectedValueOnce(new AppError('network'));
    const { result } = await setup([done('c-1', 'm-1'), done('c-2', 'm-2')]);
    freezeReads();

    await act(async () => {
      result.current.setDone({ mealId: 'm-1', localDate: DAY, done: false });
    });

    await waitFor(() => {
      expect(useToastStore.getState().toast).not.toBeNull();
    });
    // La marca vuelve con SU id, y la otra comida no se ha tocado.
    await waitFor(() => {
      expect(cached()).toEqual(expect.arrayContaining([done('c-1', 'm-1'), done('c-2', 'm-2')]));
    });
    expect(cached()).toHaveLength(2);
  });

  it('si falla marcar una comida que ya tenía otra marca, vuelve la que tenía', async () => {
    repo.markDone.mockRejectedValueOnce(new AppError('network'));
    const skipped: MealCompletion = { id: 'c-9', mealId: 'm-1', status: 'skipped' };
    const { result } = await setup([skipped]);
    freezeReads();

    await act(async () => {
      result.current.setDone({ mealId: 'm-1', localDate: DAY, done: true });
    });

    await waitFor(() => {
      expect(useToastStore.getState().toast).not.toBeNull();
    });
    await waitFor(() => {
      expect(cached()).toEqual([skipped]);
    });
  });

  it('avisa con el texto de su código y «Reintentar» si repetir puede arreglarlo', async () => {
    repo.markDone.mockRejectedValueOnce(new AppError('network'));
    const { result } = await setup();

    await act(async () => {
      result.current.setDone({ mealId: 'm-1', localDate: DAY, done: true });
    });

    await waitFor(() => {
      expect(useToastStore.getState().toast).not.toBeNull();
    });
    const toast = useToastStore.getState().toast;
    expect(toast?.messageKey).toBe(new AppError('network').userMessageKey);
    expect(toast?.onRetry).toBeDefined();
    expect(cached()).toEqual([]);
  });

  it('«Reintentar» repite EXACTAMENTE lo mismo: mismo id y misma hora', async () => {
    repo.markDone.mockRejectedValueOnce(new AppError('network'));
    const { result } = await setup();
    await act(async () => {
      result.current.setDone({ mealId: 'm-1', localDate: DAY, done: true });
    });
    await waitFor(() => {
      expect(useToastStore.getState().toast?.onRetry).toBeDefined();
    });
    const first = repo.markDone.mock.calls[0]?.[0];

    await act(async () => {
      useToastStore.getState().toast?.onRetry?.();
    });

    await waitFor(() => {
      expect(repo.markDone).toHaveBeenCalledTimes(2);
    });
    expect(repo.markDone.mock.calls[1]?.[0]).toEqual(first);
    expect(newId).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(cached()).toEqual([done('uuid-1', 'm-1')]);
    });
  });

  it('un fallo local no relee la dieta ni lo marcado: lo hecho se deshace y se ofrece «Reintentar»', async () => {
    repo.markDone.mockRejectedValueOnce(new AppError('local_storage'));
    const { result } = await setup();
    const invalidate = jest.spyOn(client, 'invalidateQueries');

    await act(async () => {
      result.current.setDone({ mealId: 'm-1', localDate: DAY, done: true });
    });

    await waitFor(() => {
      expect(useToastStore.getState().toast).not.toBeNull();
    });
    expect(useToastStore.getState().toast?.onRetry).toBeDefined();
    expect(cached()).toEqual([]);
    expect(invalidate).not.toHaveBeenCalled();
    expect(repo.forDate).not.toHaveBeenCalled();
  });
});

describe('useSetMealDone · varias a la vez', () => {
  it('las escrituras van de una en una: la segunda espera a que acabe la primera', async () => {
    const first = deferred();
    holdNextMarkDone(first.promise);
    const { result } = await setup();

    await act(async () => {
      result.current.setDone({ mealId: 'm-1', localDate: DAY, done: true });
      result.current.setDone({ mealId: 'm-2', localDate: DAY, done: true });
    });

    await waitFor(() => {
      expect(repo.markDone).toHaveBeenCalledTimes(1);
    });
    // Aunque la segunda comida ya se ve marcada, su escritura no ha salido.
    expect(cached()).toHaveLength(2);
    first.resolve();
    await waitFor(() => {
      expect(repo.markDone).toHaveBeenCalledTimes(2);
    });
  });

  it('marcar y desmarcar la misma comida seguidas llega en orden y deja la comida sin marca', async () => {
    const first = deferred();
    holdNextMarkDone(first.promise);
    const { result } = await setup();

    await act(async () => {
      result.current.setDone({ mealId: 'm-1', localDate: DAY, done: true });
    });
    await waitFor(() => {
      expect(cached()).toEqual([done('uuid-1', 'm-1')]);
    });
    await act(async () => {
      result.current.setDone({ mealId: 'm-1', localDate: DAY, done: false });
    });
    await waitFor(() => {
      expect(cached()).toEqual([]);
    });
    // El borrado espera a que el alta quede guardada (van en orden) y lleva la misma comida y día que ella.
    expect(repo.unmark).not.toHaveBeenCalled();
    first.resolve();

    await waitFor(() => {
      expect(repo.unmark).toHaveBeenCalledWith(
        expect.objectContaining({ clientId: 'cli-1', mealId: 'm-1', localDate: DAY }),
      );
    });
    await waitFor(() => {
      expect(server).toEqual([]);
    });
  });

  it('no relee lo marcado al terminar de guardar, ni a mitad ni al final: de eso se encarga la cola al vaciarse', async () => {
    const first = deferred();
    const second = deferred();
    holdNextMarkDone(first.promise);
    holdNextMarkDone(second.promise);
    const { result } = await setup();
    await act(async () => {
      result.current.setDone({ mealId: 'm-1', localDate: DAY, done: true });
      result.current.setDone({ mealId: 'm-2', localDate: DAY, done: true });
    });
    await waitFor(() => {
      expect(repo.markDone).toHaveBeenCalledTimes(1);
    });

    first.resolve();
    await waitFor(() => {
      expect(repo.markDone).toHaveBeenCalledTimes(2);
    });
    expect(repo.forDate).not.toHaveBeenCalled();

    second.resolve();
    await waitFor(() => {
      expect(client.isMutating()).toBe(0);
    });
    expect(repo.forDate).not.toHaveBeenCalled();
    expect(cached()).toEqual([done('uuid-1', 'm-1'), done('uuid-2', 'm-2')]);
  });

  it('una lectura en curso que trae lo anterior no pisa la casilla recién tocada', async () => {
    const write = deferred();
    holdNextMarkDone(write.promise);
    const { result } = await setup();
    let release!: (value: readonly MealCompletion[]) => void;
    repo.forDate.mockImplementationOnce(
      () =>
        new Promise<readonly MealCompletion[]>((resolve) => {
          release = resolve;
        }),
    );
    await act(async () => {
      void client.invalidateQueries({ queryKey: KEY });
    });
    await waitFor(() => {
      expect(repo.forDate).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      result.current.setDone({ mealId: 'm-1', localDate: DAY, done: true });
    });
    await waitFor(() => {
      expect(cached()).toEqual([done('uuid-1', 'm-1')]);
    });
    // Llega la lectura vieja (sin la marca) mientras la escritura sigue en curso: no debe quitarla.
    await act(async () => {
      release([]);
    });

    await waitFor(() => {
      expect(client.isFetching({ queryKey: KEY })).toBe(0);
    });
    expect(cached()).toEqual([done('uuid-1', 'm-1')]);
    write.resolve();
    await waitFor(() => {
      expect(server).toEqual([done('uuid-1', 'm-1')]);
    });
  });
});

describe('useSetMealDone · marcas de periodo (vista semanal y adherencia)', () => {
  const COVERS = ['2026-12-01', '2026-12-08'] as const;
  const OUTSIDE = ['2026-12-08', '2026-12-14'] as const;
  const mark = (mealId: string, status: MealMark['status'] = 'done'): MealMark => ({
    mealId,
    localDate: DAY,
    status,
  });

  /** Pinta el día y dos periodos (uno que incluye el día y otro que no) con las marcas dadas, sin relecturas después. */
  async function setupPeriods(
    initial: readonly MealCompletion[],
    covering: readonly MealMark[],
    outside: readonly MealMark[] = [],
  ) {
    server = initial;
    repo.forPeriod.mockImplementation((_userId, from) =>
      Promise.resolve(from === COVERS[0] ? covering : outside),
    );
    const rendered = await renderHook(
      () => ({
        completions: useMealCompletions(DAY),
        covering: useMealMarks(...COVERS),
        outside: useMealMarks(...OUTSIDE),
        setDone: useSetMealDone(),
      }),
      { wrapper },
    );
    await waitFor(() => {
      expect(rendered.result.current.completions.data).toEqual(initial);
      expect(rendered.result.current.covering.data).toEqual(covering);
      expect(rendered.result.current.outside.data).toEqual(outside);
    });
    repo.forDate.mockClear();
    repo.forPeriod.mockClear();
    return rendered;
  }

  it('marcar actualiza al instante el periodo que incluye el día, y no el que no lo incluye', async () => {
    const { result } = await setupPeriods([], [mark('m-9')]);

    await act(async () => {
      result.current.setDone({ mealId: 'm-1', localDate: DAY, done: true });
    });

    await waitFor(() => {
      expect(result.current.covering.data).toEqual([mark('m-9'), mark('m-1')]);
    });
    expect(result.current.outside.data).toEqual([]);
    await waitFor(() => {
      expect(client.isMutating()).toBe(0);
    });
    // Sin relectura: el servidor aún no tiene la marca.
    expect(repo.forPeriod).not.toHaveBeenCalled();
  });

  it('desmarcar la quita del periodo', async () => {
    const { result } = await setupPeriods([done('c-1', 'm-1')], [mark('m-1'), mark('m-2')]);

    await act(async () => {
      result.current.setDone({ mealId: 'm-1', localDate: DAY, done: false });
    });

    await waitFor(() => {
      expect(result.current.covering.data).toEqual([mark('m-2')]);
    });
  });

  it('si no se pudo guardar el periodo vuelve a como estaba (también una marca omitida que se había pisado)', async () => {
    repo.markDone.mockRejectedValueOnce(new AppError('local_storage'));
    const { result } = await setupPeriods(
      [{ id: 'c-9', mealId: 'm-1', status: 'skipped' }],
      [mark('m-1', 'skipped')],
    );

    await act(async () => {
      result.current.setDone({ mealId: 'm-1', localDate: DAY, done: true });
    });

    await waitFor(() => {
      expect(useToastStore.getState().toast).not.toBeNull();
    });
    expect(result.current.covering.data).toEqual([mark('m-1', 'skipped')]);
    expect(result.current.outside.data).toEqual([]);
  });

  it('una lectura del periodo en curso que trae lo anterior no pisa la marca recién tocada', async () => {
    const { result } = await setupPeriods([], []);
    let release!: (value: readonly MealMark[]) => void;
    repo.forPeriod.mockImplementationOnce(
      () =>
        new Promise<readonly MealMark[]>((resolve) => {
          release = resolve;
        }),
    );
    await act(async () => {
      void client.invalidateQueries({ queryKey: mealMarksKey('cli-1', ...COVERS) });
    });
    await waitFor(() => {
      expect(repo.forPeriod).toHaveBeenCalledTimes(1);
    });

    await act(async () => {
      result.current.setDone({ mealId: 'm-1', localDate: DAY, done: true });
    });
    await waitFor(() => {
      expect(result.current.covering.data).toEqual([mark('m-1')]);
    });
    // Llega la lectura vieja (sin la marca) mientras tanto: no debe quitarla.
    await act(async () => {
      release([]);
    });

    await waitFor(() => {
      expect(client.isFetching({ queryKey: mealMarksKey('cli-1', ...COVERS) })).toBe(0);
    });
    // Se mira la caché y no `result.current`: este se actualiza con retraso y daría por buena una caché ya pisada.
    expect(client.getQueryData(mealMarksKey('cli-1', ...COVERS))).toEqual([mark('m-1')]);
  });

  it('si no se pudo guardar y no había marca, el periodo la pierde', async () => {
    repo.markDone.mockRejectedValueOnce(new AppError('local_storage'));
    const { result } = await setupPeriods([], []);

    await act(async () => {
      result.current.setDone({ mealId: 'm-1', localDate: DAY, done: true });
    });

    await waitFor(() => {
      expect(useToastStore.getState().toast).not.toBeNull();
    });
    expect(result.current.covering.data).toEqual([]);
  });
});

describe('useMealMarks', () => {
  const MARKS: readonly MealMark[] = [
    { mealId: 'm-1', localDate: '2026-12-01', status: 'done' },
    { mealId: 'm-2', localDate: '2026-12-02', status: 'skipped' },
  ];

  it('la clave lleva la cuenta y el rango, y cuelga del prefijo de todas las marcas', () => {
    expect(mealMarksKey('cli-1', '2026-12-01', '2026-12-08')).toEqual([
      'today',
      'cli-1',
      'meal-completions',
      'period',
      '2026-12-01',
      '2026-12-08',
    ]);
    expect(mealMarksKey('cli-1', '2026-12-01', '2026-12-08')).not.toEqual(
      mealMarksKey('cli-2', '2026-12-01', '2026-12-08'),
    );
    expect(mealMarksKey('cli-1', '2026-12-01', '2026-12-08')).not.toEqual(
      mealMarksKey('cli-1', '2026-12-02', '2026-12-08'),
    );
    expect(mealMarksKey('cli-1', '2026-12-01', '2026-12-08').slice(0, 3)).toEqual(
      allMealCompletionsKey('cli-1'),
    );
  });

  it('pide las marcas de ESA cuenta en ESE rango y las deja en su clave', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.forPeriod.mockResolvedValue(MARKS);

    const { result } = await renderHook(() => useMealMarks('2026-12-01', '2026-12-08'), {
      wrapper,
    });

    await waitFor(() => {
      expect(result.current.data).toEqual(MARKS);
    });
    expect(repo.forPeriod).toHaveBeenCalledWith('cli-1', '2026-12-01', '2026-12-08');
    expect(client.getQueryData(mealMarksKey('cli-1', '2026-12-01', '2026-12-08'))).toEqual(MARKS);
  });

  it('un rango distinto es otra consulta', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.forPeriod.mockResolvedValue([]);
    type Props = { to: string };
    const { result, rerender } = await renderHook(
      (props: Props) => useMealMarks('2026-12-01', props.to),
      { wrapper, initialProps: { to: '2026-12-08' } },
    );
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    await rerender({ to: '2026-12-09' });

    await waitFor(() => {
      expect(repo.forPeriod).toHaveBeenCalledWith('cli-1', '2026-12-01', '2026-12-09');
    });
    expect(repo.forPeriod).toHaveBeenCalledTimes(2);
  });

  it('sin sesión no consulta nada', async () => {
    useSessionStore.getState().applySession(null);

    await renderHook(() => useMealMarks('2026-12-01', '2026-12-08'), { wrapper });

    expect(repo.forPeriod).not.toHaveBeenCalled();
  });

  it('invalidar todas las marcas de la cuenta también marca como viejas las del rango', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    repo.forPeriod.mockResolvedValue(MARKS);
    const { result } = await renderHook(() => useMealMarks('2026-12-01', '2026-12-08'), {
      wrapper,
    });
    await waitFor(() => {
      expect(result.current.isSuccess).toBe(true);
    });

    await act(async () => {
      await client.invalidateQueries({ queryKey: allMealCompletionsKey('cli-1') });
    });

    expect(repo.forPeriod).toHaveBeenCalledTimes(2);
  });
});
