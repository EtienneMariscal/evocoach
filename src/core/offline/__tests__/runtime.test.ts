import { addNetworkStateListener } from 'expo-network';
import type { AppStateStatus } from 'react-native';

import { getSupabase } from '@/core/supabase';

import {
  createRuntimeTriggerSources,
  startAppSyncSession,
  startRuntimeSyncSession,
  supabaseRpcClient,
} from '../runtime';
import * as native from '../native';
import * as sessionModule from '../sync-session';

// La suite entera sustituye este módulo (`src/testing/jest-setup.ts`); aquí se prueba el de verdad.
jest.unmock('../runtime');

// Los módulos nativos no se cargan en Jest: `native.ts` (SQLite, SecureStore, Crypto) y `expo-network`.
jest.mock('../native', () => ({ openOutbox: jest.fn(), closeOutbox: jest.fn() }));
jest.mock('expo-network', () => ({ addNetworkStateListener: jest.fn() }));
jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

type AppStateArg = NonNullable<Parameters<typeof createRuntimeTriggerSources>[0]>;

const addNetworkListener = jest.mocked(addNetworkStateListener);

function fakeAppState(): {
  appState: AppStateArg;
  emit: (status: AppStateStatus) => void;
  remove: jest.Mock;
} {
  let handler: ((status: AppStateStatus) => void) | undefined;
  const remove = jest.fn();
  return {
    appState: {
      addEventListener: jest.fn((_type: string, listener: (status: AppStateStatus) => void) => {
        handler = listener;
        return { remove };
      }),
    } as unknown as AppStateArg,
    emit: (status) => handler?.(status),
    remove,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('createRuntimeTriggerSources: la red', () => {
  function connectivity(): {
    emit: (state: { isConnected?: boolean }) => void;
    remove: jest.Mock;
    heard: boolean[];
    stop: () => void;
  } {
    let emit: (state: { isConnected?: boolean }) => void = () => undefined;
    const remove = jest.fn();
    addNetworkListener.mockImplementation((listener) => {
      emit = listener as (state: { isConnected?: boolean }) => void;
      return { remove };
    });
    const heard: boolean[] = [];
    const stop = createRuntimeTriggerSources(fakeAppState().appState).subscribeConnectivity(
      (online) => heard.push(online),
    );
    return { emit: (state) => emit(state), remove, heard, stop };
  }

  it('con red es true y sin red es false', () => {
    const { emit, heard } = connectivity();
    emit({ isConnected: true });
    emit({ isConnected: false });
    expect(heard).toEqual([true, false]);
  });

  it('si el sistema no sabe (isConnected undefined) se toma como con red, igual que en las consultas', () => {
    const { emit, heard } = connectivity();
    emit({});
    expect(heard).toEqual([true]);
  });

  it('dejar de escuchar quita la suscripción del sistema', () => {
    const { stop, remove } = connectivity();
    expect(remove).not.toHaveBeenCalled();
    stop();
    expect(remove).toHaveBeenCalledTimes(1);
  });
});

describe('createRuntimeTriggerSources: el primer plano', () => {
  it('avisa solo al pasar a «active»', () => {
    const { appState, emit } = fakeAppState();
    const listener = jest.fn();
    createRuntimeTriggerSources(appState).subscribeForeground(listener);

    emit('background');
    emit('inactive');
    expect(listener).not.toHaveBeenCalled();
    emit('active');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('escucha los cambios del estado de la app y puede dejar de hacerlo', () => {
    const { appState, remove } = fakeAppState();
    const stop = createRuntimeTriggerSources(appState).subscribeForeground(jest.fn());
    expect(appState.addEventListener).toHaveBeenCalledWith('change', expect.any(Function));
    stop();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('por defecto usa el AppState de React Native', () => {
    expect(() => createRuntimeTriggerSources()).not.toThrow();
  });
});

describe('startRuntimeSyncSession', () => {
  it('arranca la sesión con la outbox del dispositivo y los avisos reales', async () => {
    const startSession = jest
      .spyOn(sessionModule, 'startSyncSession')
      .mockResolvedValue({} as sessionModule.SyncSession);
    const send = jest.fn();
    const refreshSession = jest.fn();

    await startRuntimeSyncSession('user-1', { send, refreshSession });

    expect(startSession).toHaveBeenCalledTimes(1);
    const deps = startSession.mock.calls[0]?.[0];
    expect(deps).toMatchObject({
      userId: 'user-1',
      openOutbox: native.openOutbox,
      closeOutbox: native.closeOutbox,
      send,
      refreshSession,
    });
    expect(typeof deps?.sources.subscribeConnectivity).toBe('function');
    expect(typeof deps?.sources.subscribeForeground).toBe('function');
    startSession.mockRestore();
  });
});

describe('supabaseRpcClient y startAppSyncSession', () => {
  function fakeSupabase() {
    const abortSignal = jest.fn(() => Promise.resolve({ data: null, error: null }));
    const rpc = jest.fn(() => ({ abortSignal }));
    // `from('workout_logs').delete().eq().eq().abortSignal()`: el borrado directo del entreno descartado.
    const secondEq = jest.fn(() => ({ abortSignal }));
    const firstEq = jest.fn(() => ({ eq: secondEq }));
    const remove = jest.fn(() => ({ eq: firstEq }));
    const from = jest.fn(() => ({ delete: remove }));
    const refreshSession = jest.fn(() => Promise.resolve({ data: { session: {} }, error: null }));
    jest.mocked(getSupabase).mockReturnValue({ rpc, from, auth: { refreshSession } } as never);
    return { rpc, abortSignal, refreshSession, from, firstEq, secondEq };
  }

  it('cada RPC llama a la de la base con sus argumentos y aborta con la señal del motor', async () => {
    const { rpc, abortSignal } = fakeSupabase();
    const signal = new AbortController().signal;
    const upsertArgs = {
      p_id: 'a',
      p_meal_id: 'b',
      p_local_date: '2026-12-09',
      p_status: 'done' as const,
      p_client_updated_at: '2026-12-09T10:00:00.000Z',
    };
    await supabaseRpcClient.upsert_meal_completion(upsertArgs, signal);
    expect(rpc).toHaveBeenLastCalledWith('upsert_meal_completion', upsertArgs);
    expect(abortSignal).toHaveBeenLastCalledWith(signal);

    const deleteArgs = {
      p_meal_id: 'b',
      p_local_date: '2026-12-09',
      p_client_updated_at: '2026-12-09T10:00:00.000Z',
    };
    await supabaseRpcClient.delete_meal_completion(deleteArgs, signal);
    expect(rpc).toHaveBeenLastCalledWith('delete_meal_completion', deleteArgs);
    expect(abortSignal).toHaveBeenLastCalledWith(signal);

    const measureArgs = {
      p_id: 'a',
      p_type: 'weight' as const,
      p_local_date: '2026-12-09',
      p_value: 72.5,
      p_client_updated_at: '2026-12-09T10:00:00.000Z',
    };
    await supabaseRpcClient.upsert_measurement(measureArgs, signal);
    expect(rpc).toHaveBeenLastCalledWith('upsert_measurement', measureArgs);
    expect(abortSignal).toHaveBeenLastCalledWith(signal);

    // Un entreno en curso va con las dos horas nulas: llegan como `null` tal cual, sin convertirlas.
    const workoutArgs = {
      p_id: 'a',
      p_plan_day_id: 'b',
      p_local_date: '2026-12-09',
      p_status: 'in_progress' as const,
      p_started_at: '2026-12-09T09:00:00.000Z',
      p_finished_at: null,
      p_client_updated_at: '2026-12-09T10:00:00.000Z',
    };
    await supabaseRpcClient.upsert_workout_log(workoutArgs, signal);
    expect(rpc).toHaveBeenLastCalledWith('upsert_workout_log', workoutArgs);
    expect(abortSignal).toHaveBeenLastCalledWith(signal);

    const setsArgs = { p_sets: [{ id: 'a', workout_log_id: 'b', set_index: 1 }] };
    await supabaseRpcClient.upsert_set_logs(setsArgs, signal);
    expect(rpc).toHaveBeenLastCalledWith('upsert_set_logs', setsArgs);
    expect(abortSignal).toHaveBeenLastCalledWith(signal);

    const deleteSetArgs = {
      p_workout_log_id: 'a',
      p_routine_exercise_id: 'b',
      p_set_index: 1,
      p_client_updated_at: '2026-12-09T10:00:00.000Z',
    };
    await supabaseRpcClient.delete_set_log(deleteSetArgs, signal);
    expect(rpc).toHaveBeenLastCalledWith('delete_set_log', deleteSetArgs);
    expect(abortSignal).toHaveBeenLastCalledWith(signal);
  });

  it('descartar un entreno NO llama a una RPC: borra de workout_logs ese id y solo si sigue en curso, con la señal', async () => {
    const { rpc, abortSignal, from, firstEq, secondEq } = fakeSupabase();
    const signal = new AbortController().signal;

    await supabaseRpcClient.delete_workout_log({ p_id: 'entreno-1' }, signal);

    expect(rpc).not.toHaveBeenCalled();
    expect(from).toHaveBeenCalledWith('workout_logs');
    expect(firstEq).toHaveBeenCalledWith('id', 'entreno-1');
    expect(secondEq).toHaveBeenCalledWith('status', 'in_progress');
    expect(abortSignal).toHaveBeenCalledWith(signal);
  });

  it('startAppSyncSession arranca la sesión con el emisor de RPC y la renovación de la sesión de Supabase', async () => {
    const { refreshSession } = fakeSupabase();
    const startSession = jest
      .spyOn(sessionModule, 'startSyncSession')
      .mockResolvedValue({} as sessionModule.SyncSession);

    await startAppSyncSession('user-1');

    const deps = startSession.mock.calls[0]?.[0];
    expect(deps?.userId).toBe('user-1');
    expect(typeof deps?.send).toBe('function');
    expect(await deps?.refreshSession()).toBe('renewed');
    expect(refreshSession).toHaveBeenCalledTimes(1);
    startSession.mockRestore();
  });
});
