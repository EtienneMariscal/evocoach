import { addNetworkStateListener } from 'expo-network';
import type { AppStateStatus } from 'react-native';

import { createRuntimeTriggerSources, startRuntimeSyncSession } from '../runtime';
import * as native from '../native';
import * as sessionModule from '../sync-session';

// Los módulos nativos no se cargan en Jest: `native.ts` (SQLite, SecureStore, Crypto) y `expo-network`.
jest.mock('../native', () => ({ openOutbox: jest.fn(), closeOutbox: jest.fn() }));
jest.mock('expo-network', () => ({ addNetworkStateListener: jest.fn() }));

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
