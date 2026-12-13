import { addNetworkStateListener } from 'expo-network';
import type { AppStateStatus } from 'react-native';

import { getSupabase } from '@/core/supabase';

import {
  createRuntimeTriggerSources,
  discardLocalQueue,
  startAppSyncSession,
  startRuntimeSyncSession,
  supabaseRpcClient,
  type AuthEvents,
} from '../runtime';
import * as native from '../native';
import * as sessionModule from '../sync-session';
import { getActiveSyncSession, setActiveSyncSession } from '../sync-writer';

type SyncSession = sessionModule.SyncSession;

// La suite entera sustituye este módulo (`src/testing/jest-setup.ts`); aquí se prueba el de verdad.
jest.unmock('../runtime');

// Los módulos nativos no se cargan en Jest: `native.ts` (SQLite, SecureStore, Crypto) y `expo-network`.
jest.mock('../native', () => ({
  openOutbox: jest.fn(),
  closeOutbox: jest.fn(),
  deleteOutbox: jest.fn(() => Promise.resolve()),
}));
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

describe('discardLocalQueue (T6.10)', () => {
  const order: string[] = [];

  function fakeSession(userId: string, stop: () => Promise<void>): SyncSession {
    return { userId, stop } as unknown as SyncSession;
  }

  beforeEach(() => {
    order.length = 0;
    jest.mocked(native.deleteOutbox).mockImplementation(() => {
      order.push('delete');
      return Promise.resolve();
    });
  });
  afterEach(() => {
    setActiveSyncSession(null);
  });

  it('para la sesión de esa cuenta y SOLO después borra la cola con su clave', async () => {
    const session = fakeSession('cli-1', () => {
      order.push('stop');
      return Promise.resolve();
    });
    setActiveSyncSession(session);

    await discardLocalQueue('cli-1');

    expect(order).toEqual(['stop', 'delete']);
    expect(native.deleteOutbox).toHaveBeenCalledWith('cli-1');
    expect(getActiveSyncSession('cli-1')).toBeNull();
  });

  it('sin sesión de esa cuenta solo borra la cola', async () => {
    await discardLocalQueue('cli-1');
    expect(order).toEqual(['delete']);
  });

  it('no para la sesión de OTRA cuenta', async () => {
    const stop = jest.fn(() => Promise.resolve());
    const other = fakeSession('cli-2', stop);
    setActiveSyncSession(other);

    await discardLocalQueue('cli-1');

    expect(stop).not.toHaveBeenCalled();
    expect(getActiveSyncSession('cli-2')).toBe(other);
  });

  it('si la sesión no se puede parar, no borra nada y lo cuenta a quien llama', async () => {
    setActiveSyncSession(fakeSession('cli-1', () => Promise.reject(new Error('no cierra'))));

    await expect(discardLocalQueue('cli-1')).rejects.toThrow('no cierra');

    expect(native.deleteOutbox).not.toHaveBeenCalled();
  });
});

describe('createRuntimeTriggerSources: la sesión (T6.10)', () => {
  type AuthListener = (event: string, session: { user: { id: string } } | null) => void;

  function fakeAuth(): {
    auth: () => AuthEvents;
    emit: AuthListener;
    unsubscribe: jest.Mock;
    subscribed: () => number;
  } {
    let listener: AuthListener = () => undefined;
    const unsubscribe = jest.fn();
    let subscribed = 0;
    const events: AuthEvents = {
      onAuthStateChange: (callback) => {
        subscribed += 1;
        listener = callback;
        return { data: { subscription: { unsubscribe } } };
      },
    };
    return {
      auth: () => events,
      emit: (event, session) => {
        listener(event, session);
      },
      unsubscribe,
      subscribed: () => subscribed,
    };
  }

  function listen() {
    const { auth, emit, unsubscribe, subscribed } = fakeAuth();
    const heard: string[] = [];
    const stop = createRuntimeTriggerSources(
      fakeAppState().appState,
      auth,
    ).subscribeSessionRenewed?.((userId) => heard.push(userId));
    return { emit, heard, stop, unsubscribe, subscribed };
  }

  it('iniciar sesión y renovar el token avisan con la cuenta', () => {
    const { emit, heard } = listen();
    emit('SIGNED_IN', { user: { id: 'cli-1' } });
    emit('TOKEN_REFRESHED', { user: { id: 'cli-2' } });
    expect(heard).toEqual(['cli-1', 'cli-2']);
  });

  it('el resto de eventos no avisan: no dicen que haya una sesión válida', () => {
    const { emit, heard } = listen();
    for (const event of ['SIGNED_OUT', 'INITIAL_SESSION', 'USER_UPDATED', 'PASSWORD_RECOVERY']) {
      emit(event, { user: { id: 'cli-1' } });
    }
    expect(heard).toEqual([]);
  });

  it('un evento de sesión válida SIN sesión no avisa', () => {
    const { emit, heard } = listen();
    emit('SIGNED_IN', null);
    emit('TOKEN_REFRESHED', null);
    expect(heard).toEqual([]);
  });

  it('dejar de escuchar quita la suscripción de la autenticación, una sola vez', () => {
    const { stop, unsubscribe, subscribed } = listen();
    expect(subscribed()).toBe(1);
    expect(unsubscribe).not.toHaveBeenCalled();
    stop?.();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('el cliente de Supabase no se pide hasta que alguien escucha (es perezoso)', () => {
    const auth = jest.fn(() => fakeAuth().auth());
    const sources = createRuntimeTriggerSources(fakeAppState().appState, auth);
    expect(auth).not.toHaveBeenCalled();
    sources.subscribeSessionRenewed?.(jest.fn());
    expect(auth).toHaveBeenCalledTimes(1);
  });

  it('por defecto escucha el `auth` del cliente de Supabase', () => {
    const { auth, emit } = fakeAuth();
    jest.mocked(getSupabase).mockReturnValue({ auth: auth() } as never);
    const heard: string[] = [];
    createRuntimeTriggerSources(fakeAppState().appState).subscribeSessionRenewed?.((userId) =>
      heard.push(userId),
    );
    emit('SIGNED_IN', { user: { id: 'cli-1' } });
    expect(heard).toEqual(['cli-1']);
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
    expect(typeof deps?.sources.subscribeSessionRenewed).toBe('function');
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
