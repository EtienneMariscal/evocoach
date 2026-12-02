import { onlineManager } from '@tanstack/react-query';

import { addLogSink, resetLogSinks, type LogRecord } from '@/core/logging';

import { connectOnlineManager, type NetworkSnapshot, type NetworkSource } from '../online-manager';

type FakeSource = NetworkSource & {
  readonly emit: (state: NetworkSnapshot) => void;
  readonly listenerCount: () => number;
};

/** Una fuente de red de mentira: la lectura inicial la resuelve la prueba y los eventos los lanza `emit`. */
function fakeSource(initial: Promise<NetworkSnapshot>): FakeSource {
  const listeners = new Set<(state: NetworkSnapshot) => void>();
  return {
    getState: () => initial,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emit: (state) => {
      listeners.forEach((listener) => {
        listener(state);
      });
    },
    listenerCount: () => listeners.size,
  };
}

/** Deja que se resuelvan las promesas pendientes. */
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const records: LogRecord[] = [];

beforeEach(() => {
  records.length = 0;
  resetLogSinks();
  addLogSink((record) => records.push(record));
  onlineManager.setOnline(true);
});

afterEach(() => {
  // Vuelve al estado de fábrica para que una prueba no dependa de la anterior.
  onlineManager.setEventListener(() => () => undefined);
  onlineManager.setOnline(true);
  resetLogSinks();
});

describe('connectOnlineManager', () => {
  it('toma el estado que tenga el sistema al arrancar (sin red)', async () => {
    connectOnlineManager(fakeSource(Promise.resolve({ isConnected: false })));
    await flush();

    expect(onlineManager.isOnline()).toBe(false);
  });

  it('toma el estado inicial con red', async () => {
    onlineManager.setOnline(false);
    connectOnlineManager(fakeSource(Promise.resolve({ isConnected: true })));
    await flush();

    expect(onlineManager.isOnline()).toBe(true);
  });

  it('sigue los cambios: se va la red y vuelve', async () => {
    const source = fakeSource(Promise.resolve({ isConnected: true }));
    connectOnlineManager(source);
    await flush();

    source.emit({ isConnected: false });
    expect(onlineManager.isOnline()).toBe(false);
    source.emit({ isConnected: true });
    expect(onlineManager.isOnline()).toBe(true);
  });

  it('un evento que llega antes de la lectura inicial gana a esa lectura (que ya es vieja)', async () => {
    let resolveInitial: (state: NetworkSnapshot) => void = () => undefined;
    const source = fakeSource(
      new Promise((resolve) => {
        resolveInitial = resolve;
      }),
    );
    connectOnlineManager(source);

    source.emit({ isConnected: true });
    resolveInitial({ isConnected: false });
    await flush();

    expect(onlineManager.isOnline()).toBe(true);
  });

  it('si el sistema no sabe si hay conexión, no se pausa nada', async () => {
    const source = fakeSource(Promise.resolve({}));
    connectOnlineManager(source);
    await flush();
    expect(onlineManager.isOnline()).toBe(true);

    source.emit({ isConnected: undefined });
    expect(onlineManager.isOnline()).toBe(true);
  });

  it('si no se puede leer el estado inicial sigue en línea, no lanza y lo registra sin datos', async () => {
    connectOnlineManager(fakeSource(Promise.reject(new TypeError('módulo nativo no disponible'))));
    await flush();

    expect(onlineManager.isOnline()).toBe(true);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ level: 'warn', event: 'network.state_read_failed' });
    expect(JSON.stringify(records[0]?.fields)).not.toMatch(/módulo/u);
  });

  it('si la fuente lanza al leer o al suscribirse, no lanza ni se cae: sigue en línea y lo registra', async () => {
    const broken: NetworkSource = {
      getState: () => {
        throw new TypeError('módulo nativo no disponible');
      },
      subscribe: () => {
        throw new TypeError('módulo nativo no disponible');
      },
    };

    expect(() => {
      connectOnlineManager(broken);
    }).not.toThrow();
    await flush();

    expect(onlineManager.isOnline()).toBe(true);
    expect(records.map((record) => record.event).sort()).toEqual([
      'network.state_read_failed',
      'network.subscribe_failed',
    ]);
    expect(JSON.stringify(records)).not.toMatch(/módulo/u);
  });

  it('al conectar otra fuente suelta la anterior', async () => {
    const first = fakeSource(Promise.resolve({ isConnected: true }));
    const second = fakeSource(Promise.resolve({ isConnected: true }));
    connectOnlineManager(first);
    connectOnlineManager(second);
    await flush();

    expect(first.listenerCount()).toBe(0);
    expect(second.listenerCount()).toBe(1);
    first.emit({ isConnected: false });
    expect(onlineManager.isOnline()).toBe(true);
  });

  it('si TanStack lo suelta y lo vuelve a pedir, vuelve a leer el estado del sistema', async () => {
    const reads: boolean[] = [];
    const source: NetworkSource = {
      getState: () => {
        const isConnected = reads.length === 0;
        reads.push(isConnected);
        return Promise.resolve({ isConnected });
      },
      subscribe: () => () => undefined,
    };
    connectOnlineManager(source);
    await flush();
    expect(onlineManager.isOnline()).toBe(true);

    // Sin nadie escuchando, TanStack llama a la limpieza; al volver a escuchar monta de nuevo.
    const stop = onlineManager.subscribe(() => undefined);
    stop();
    const again = onlineManager.subscribe(() => undefined);
    await flush();

    expect(reads).toEqual([true, false]);
    expect(onlineManager.isOnline()).toBe(false);
    again();
  });
});
