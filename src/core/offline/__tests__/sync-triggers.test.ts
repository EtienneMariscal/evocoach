import { addLogSink, resetLogSinks, type LogRecord } from '@/core/logging';

import type { SyncRunSummary } from '../sync-engine';
import {
  FOREGROUND_WAKE_MIN_INTERVAL_MS,
  startSyncTriggers,
  type SyncTriggerSources,
  type SyncTriggersOptions,
} from '../sync-triggers';

const SUMMARY: SyncRunSummary = { outcome: 'idle', sent: 1, retried: 0, failed: 0 };

type Fakes = {
  engine: {
    run: jest.Mock<Promise<SyncRunSummary>, []>;
    wake: jest.Mock<Promise<SyncRunSummary>, []>;
  };
  sources: SyncTriggerSources;
  online: (value: boolean) => void;
  foreground: () => void;
  unsubscribeConnectivity: jest.Mock;
  unsubscribeForeground: jest.Mock;
  clock: { now: number };
};

/** Un motor y unas fuentes de mentira: quien prueba dispara los avisos a mano. */
function fakes(): Fakes {
  let connectivityListener: ((online: boolean) => void) | undefined;
  let foregroundListener: (() => void) | undefined;
  const unsubscribeConnectivity = jest.fn();
  const unsubscribeForeground = jest.fn();
  return {
    engine: {
      run: jest.fn(() => Promise.resolve(SUMMARY)),
      wake: jest.fn(() => Promise.resolve(SUMMARY)),
    },
    sources: {
      subscribeConnectivity: (listener) => {
        connectivityListener = listener;
        return unsubscribeConnectivity;
      },
      subscribeForeground: (listener) => {
        foregroundListener = listener;
        return unsubscribeForeground;
      },
    },
    online: (value) => connectivityListener?.(value),
    foreground: () => foregroundListener?.(),
    unsubscribeConnectivity,
    unsubscribeForeground,
    clock: { now: 1_000_000 },
  };
}

/** Deja que las promesas pendientes (los avisos se atienden un instante después) lleguen a su fin. */
const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i += 1) {
    await Promise.resolve();
  }
};

function start(f: Fakes, options: SyncTriggersOptions = {}): ReturnType<typeof startSyncTriggers> {
  return startSyncTriggers(f.engine, f.sources, { now: () => f.clock.now, ...options });
}

let records: LogRecord[] = [];
beforeEach(() => {
  records = [];
  addLogSink((record) => records.push(record));
});
afterEach(() => {
  resetLogSinks();
});

describe('arranque', () => {
  it('despierta al motor una vez, para que salga lo que quedó de la vez anterior', async () => {
    const f = fakes();
    start(f);
    await flush();
    expect(f.engine.wake).toHaveBeenCalledTimes(1);
    expect(f.engine.run).not.toHaveBeenCalled();
  });
});

describe('red', () => {
  it('al recuperarse la conexión despierta al motor', async () => {
    const f = fakes();
    start(f);
    await flush();
    f.online(true);
    await flush();
    expect(f.engine.wake).toHaveBeenCalledTimes(2);
  });

  it('perder la conexión no hace nada: el primer envío que falle lo detecta', async () => {
    const f = fakes();
    start(f);
    await flush();
    f.online(false);
    await flush();
    expect(f.engine.wake).toHaveBeenCalledTimes(1);
    expect(f.engine.run).not.toHaveBeenCalled();
  });

  it('cada vez que vuelve la red despierta, sin freno (es un cambio de estado, no un salto de pantalla)', async () => {
    const f = fakes();
    start(f);
    await flush();
    for (let i = 0; i < 3; i += 1) {
      f.online(false);
      f.online(true);
    }
    await flush();
    expect(f.engine.wake).toHaveBeenCalledTimes(4);
  });
});

describe('primer plano', () => {
  it('la primera vez despierta al motor', async () => {
    const f = fakes();
    start(f);
    await flush();
    f.foreground();
    await flush();
    expect(f.engine.wake).toHaveBeenCalledTimes(2);
  });

  it('dos vueltas seguidas dentro del intervalo despiertan una sola vez', async () => {
    const f = fakes();
    start(f);
    await flush();
    f.foreground();
    f.clock.now += FOREGROUND_WAKE_MIN_INTERVAL_MS - 1;
    f.foreground();
    await flush();
    expect(f.engine.wake).toHaveBeenCalledTimes(2);
  });

  it('pasado el intervalo vuelve a despertar', async () => {
    const f = fakes();
    start(f);
    await flush();
    f.foreground();
    f.clock.now += FOREGROUND_WAKE_MIN_INTERVAL_MS;
    f.foreground();
    await flush();
    expect(f.engine.wake).toHaveBeenCalledTimes(3);
  });

  it('el intervalo se puede cambiar', async () => {
    const f = fakes();
    start(f, { foregroundMinIntervalMs: 50 });
    await flush();
    f.foreground();
    f.clock.now += 50;
    f.foreground();
    await flush();
    expect(f.engine.wake).toHaveBeenCalledTimes(3);
  });

  it('el freno del primer plano no se lleva por delante a la red que vuelve', async () => {
    const f = fakes();
    start(f);
    await flush();
    f.foreground();
    f.online(true);
    await flush();
    expect(f.engine.wake).toHaveBeenCalledTimes(3);
  });

  it('un salto de pantalla dentro del intervalo no mueve el reloj del freno', async () => {
    const f = fakes();
    start(f);
    await flush();
    f.foreground(); // t = 0: despierta
    f.clock.now += 6_000;
    f.foreground(); // t = 6 s: frenado
    f.clock.now += 6_000;
    f.foreground(); // t = 12 s: han pasado más de 10 s desde el que despertó
    await flush();
    expect(f.engine.wake).toHaveBeenCalledTimes(3);
  });

  it('usa Date.now si no se le da reloj', async () => {
    const now = jest.spyOn(Date, 'now');
    try {
      const f = fakes();
      startSyncTriggers(f.engine, f.sources);
      await flush();
      now.mockReturnValue(1_000_000);
      f.foreground();
      now.mockReturnValue(1_000_000 + FOREGROUND_WAKE_MIN_INTERVAL_MS);
      f.foreground();
      await flush();
      expect(f.engine.wake).toHaveBeenCalledTimes(3);
    } finally {
      now.mockRestore();
    }
  });

  it('la primera vez despierta aunque el reloj esté en cero (no hay un «último» con el que comparar)', async () => {
    const f = fakes();
    f.clock.now = 0;
    start(f);
    await flush();
    f.foreground();
    await flush();
    expect(f.engine.wake).toHaveBeenCalledTimes(2);
  });
});

describe('tras encolar y a mano', () => {
  it('afterEnqueue manda el motor a enviar ya, sin quitar esperas', async () => {
    const f = fakes();
    const triggers = start(f);
    await flush();
    triggers.afterEnqueue();
    await flush();
    expect(f.engine.run).toHaveBeenCalledTimes(1);
    expect(f.engine.wake).toHaveBeenCalledTimes(1);
  });

  it('syncNow adelanta lo que espera y da cómo acabó', async () => {
    const f = fakes();
    const triggers = start(f);
    await flush();
    await expect(triggers.syncNow()).resolves.toBe(SUMMARY);
    expect(f.engine.wake).toHaveBeenCalledTimes(2);
  });
});

describe('parar', () => {
  it('deja de escuchar las dos fuentes', async () => {
    const f = fakes();
    const triggers = start(f);
    await flush();
    triggers.stop();
    expect(f.unsubscribeConnectivity).toHaveBeenCalledTimes(1);
    expect(f.unsubscribeForeground).toHaveBeenCalledTimes(1);
  });

  it('desde entonces ningún aviso despierta al motor', async () => {
    const f = fakes();
    const triggers = start(f);
    await flush();
    triggers.stop();
    f.online(true);
    f.foreground();
    triggers.afterEnqueue();
    await flush();
    expect(f.engine.wake).toHaveBeenCalledTimes(1);
    expect(f.engine.run).not.toHaveBeenCalled();
  });

  it('pararlo dos veces deja de escuchar una sola vez', async () => {
    const f = fakes();
    const triggers = start(f);
    triggers.stop();
    triggers.stop();
    expect(f.unsubscribeConnectivity).toHaveBeenCalledTimes(1);
  });

  it('una fuente que falla al dejar de escuchar no impide soltar la otra', async () => {
    const f = fakes();
    f.unsubscribeConnectivity.mockImplementation(() => {
      throw new Error('native module gone');
    });
    const triggers = start(f);
    triggers.stop();
    expect(f.unsubscribeForeground).toHaveBeenCalledTimes(1);
    expect(records.find((r) => r.event === 'sync.trigger_unsubscribe_failed')?.level).toBe('warn');
  });
});

describe('fallos', () => {
  it('si no se puede escuchar la red, se avisa y el resto sigue funcionando', async () => {
    const f = fakes();
    const sources: SyncTriggerSources = {
      ...f.sources,
      subscribeConnectivity: () => {
        throw new Error('expo-network missing');
      },
    };
    const triggers = startSyncTriggers(f.engine, sources, { now: () => f.clock.now });
    await flush();
    f.foreground();
    triggers.afterEnqueue();
    await flush();
    expect(f.engine.wake).toHaveBeenCalledTimes(2);
    expect(f.engine.run).toHaveBeenCalledTimes(1);
    expect(records.find((r) => r.event === 'sync.trigger_subscribe_failed')?.fields).toEqual({
      reason: 'connectivity',
      name: 'Error',
    });
  });

  it('si no se puede escuchar el primer plano, se avisa y la red sigue funcionando', async () => {
    const f = fakes();
    const sources: SyncTriggerSources = {
      ...f.sources,
      subscribeForeground: () => {
        throw new Error('AppState broken');
      },
    };
    startSyncTriggers(f.engine, sources, { now: () => f.clock.now });
    await flush();
    f.online(true);
    await flush();
    expect(f.engine.wake).toHaveBeenCalledTimes(2);
    expect(records.find((r) => r.event === 'sync.trigger_subscribe_failed')?.fields).toMatchObject({
      reason: 'foreground',
    });
  });

  it('un motor que falla no deja una promesa sin atender: se avisa del tipo de fallo', async () => {
    const f = fakes();
    f.engine.wake.mockRejectedValue(new TypeError('peso 72,5 kg de Ana'));
    start(f);
    await flush();
    const record = records.find((r) => r.event === 'sync.trigger_failed');
    expect(record?.level).toBe('warn');
    expect(JSON.stringify(record?.fields)).not.toMatch(/Ana|72,5/);
  });

  it('un motor que lanza al instante, sin ser async, también se atiende', async () => {
    const f = fakes();
    f.engine.run.mockImplementation(() => {
      throw new Error('boom');
    });
    const triggers = start(f);
    triggers.afterEnqueue();
    await flush();
    expect(records.find((r) => r.event === 'sync.trigger_failed')).toBeDefined();
  });
});
