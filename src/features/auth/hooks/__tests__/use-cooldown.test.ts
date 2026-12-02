import { act, renderHook } from '@testing-library/react-native';

import { useCooldown } from '../use-cooldown';

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

/** Pasa los segundos de uno en uno: cada bajada vuelve a pintar y programa la siguiente. */
async function tick(seconds: number) {
  for (let second = 0; second < seconds; second += 1) {
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });
  }
}

describe('useCooldown', () => {
  it('empieza en el total y baja de uno en uno por segundo', async () => {
    const { result } = await renderHook(() => useCooldown(3));
    expect(result.current.remaining).toBe(3);

    await tick(1);
    expect(result.current.remaining).toBe(2);

    await tick(2);
    expect(result.current.remaining).toBe(0);
  });

  it('se queda en cero sin bajar de ahí', async () => {
    const { result } = await renderHook(() => useCooldown(1));

    await tick(10);

    expect(result.current.remaining).toBe(0);
  });

  it('restart vuelve a empezar', async () => {
    const { result } = await renderHook(() => useCooldown(2));
    await tick(2);

    await act(async () => {
      result.current.restart();
    });

    expect(result.current.remaining).toBe(2);
    await tick(1);
    expect(result.current.remaining).toBe(1);
  });

  it('al desmontar cancela su temporizador', async () => {
    const scheduled = jest.spyOn(globalThis, 'setTimeout');
    const cancelled = jest.spyOn(globalThis, 'clearTimeout');
    const { unmount } = await renderHook(() => useCooldown(5));
    const index = scheduled.mock.calls.findIndex(([, delay]) => delay === 1000);
    expect(index).toBeGreaterThanOrEqual(0);
    const timer: unknown = scheduled.mock.results[index]?.value;

    await unmount();

    expect(cancelled).toHaveBeenCalledWith(timer);
    scheduled.mockRestore();
    cancelled.mockRestore();
  });
});
