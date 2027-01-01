import { act, renderHook } from '@testing-library/react-native';

import { useRestTimer } from '../use-rest-timer';

const NOW = new Date(2026, 11, 9, 12, 0, 0);

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useRestTimer', () => {
  it('al principio no hay descanso en marcha', async () => {
    const { result } = await renderHook(() => useRestTimer());

    expect(result.current.remaining).toBeNull();
  });

  it('empieza con los segundos que se le piden y cuenta atrás cada segundo', async () => {
    const { result } = await renderHook(() => useRestTimer());

    await act(async () => {
      result.current.start(90);
    });
    expect(result.current.remaining).toBe(90);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });
    expect(result.current.remaining).toBe(89);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(29_000);
    });
    expect(result.current.remaining).toBe(60);
  });

  it('llega a cero, se queda en cero y deja de repintar', async () => {
    const { result } = await renderHook(() => useRestTimer());
    await act(async () => {
      result.current.start(3);
    });

    await act(async () => {
      await jest.advanceTimersByTimeAsync(3000);
    });
    expect(result.current.remaining).toBe(0);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });
    expect(result.current.remaining).toBe(0);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('sumar suma 15 s al descanso en marcha', async () => {
    const { result } = await renderHook(() => useRestTimer());
    await act(async () => {
      result.current.start(30);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });

    await act(async () => {
      result.current.extend();
    });

    expect(result.current.remaining).toBe(35);
  });

  it('sumar a un descanso terminado empieza otro de 15 s', async () => {
    const { result } = await renderHook(() => useRestTimer());
    await act(async () => {
      result.current.start(2);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5000);
    });
    expect(result.current.remaining).toBe(0);

    await act(async () => {
      result.current.extend();
    });

    expect(result.current.remaining).toBe(15);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });
    expect(result.current.remaining).toBe(14);
  });

  it('sumar sin descanso en marcha no empieza nada', async () => {
    const { result } = await renderHook(() => useRestTimer());

    await act(async () => {
      result.current.extend();
    });

    expect(result.current.remaining).toBeNull();
  });

  it('saltar quita el descanso y no vuelve solo', async () => {
    const { result } = await renderHook(() => useRestTimer());
    await act(async () => {
      result.current.start(60);
    });

    await act(async () => {
      result.current.skip();
    });

    expect(result.current.remaining).toBeNull();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5000);
    });
    expect(result.current.remaining).toBeNull();
  });

  it('empezar otro descanso sustituye al que había', async () => {
    const { result } = await renderHook(() => useRestTimer());
    await act(async () => {
      result.current.start(60);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(20_000);
    });

    await act(async () => {
      result.current.start(90);
    });

    expect(result.current.remaining).toBe(90);
  });

  it('al empezar usa la hora de AHORA aunque el reloj haya avanzado sin repintar', async () => {
    const { result } = await renderHook(() => useRestTimer());

    await act(async () => {
      jest.setSystemTime(new Date(NOW.getTime() + 3_600_000));
    });
    await act(async () => {
      result.current.start(30);
    });

    expect(result.current.remaining).toBe(30);
  });

  it('sumar a un descanso terminado hace rato empieza uno de 15 s desde AHORA', async () => {
    const { result } = await renderHook(() => useRestTimer());
    await act(async () => {
      result.current.start(2);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(5000);
    });
    expect(result.current.remaining).toBe(0);

    await act(async () => {
      jest.setSystemTime(new Date(Date.now() + 300_000));
    });
    await act(async () => {
      result.current.extend();
    });

    expect(result.current.remaining).toBe(15);
  });

  it('tras un rato sin repintar (segundo plano) marca lo que de verdad queda', async () => {
    const { result } = await renderHook(() => useRestTimer());
    await act(async () => {
      result.current.start(60);
    });

    // El reloj avanza 40 s de golpe y solo salta un tick: lo que queda sale de la hora, no de los ticks contados.
    await act(async () => {
      jest.setSystemTime(new Date(NOW.getTime() + 40_000));
      await jest.advanceTimersByTimeAsync(1000);
    });

    expect(result.current.remaining).toBe(19);
  });

  it('restar quita 15 s, y si queda menos acaba', async () => {
    const { result } = await renderHook(() => useRestTimer());
    await act(async () => {
      result.current.start(20);
    });

    await act(async () => {
      result.current.reduce();
    });
    expect(result.current.remaining).toBe(5);

    await act(async () => {
      result.current.reduce();
    });
    expect(result.current.remaining).toBe(0);
  });

  it('restar sin descanso en marcha no empieza nada', async () => {
    const { result } = await renderHook(() => useRestTimer());

    await act(async () => {
      result.current.reduce();
    });

    expect(result.current.remaining).toBeNull();
  });

  it('el entero crece solo si lo que queda ya no cabe, y alargar uno terminado empieza de nuevo', async () => {
    const { result } = await renderHook(() => useRestTimer());
    await act(async () => {
      result.current.start(60);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(20_000);
    });
    await act(async () => {
      result.current.extend();
    });
    expect([result.current.remaining, result.current.total]).toEqual([55, 60]);

    await act(async () => {
      result.current.extend();
    });
    expect([result.current.remaining, result.current.total]).toEqual([70, 70]);

    await act(async () => {
      await jest.advanceTimersByTimeAsync(70_000);
    });
    await act(async () => {
      result.current.extend();
    });
    expect([result.current.remaining, result.current.total]).toEqual([15, 15]);
  });
});
