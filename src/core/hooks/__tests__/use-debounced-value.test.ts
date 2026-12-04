import { act, renderHook } from '@testing-library/react-native';

import { useDebouncedValue } from '../use-debounced-value';

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

function setUp(initial: string, delayMs = 250) {
  return renderHook((props: { value: string }) => useDebouncedValue(props.value, delayMs), {
    initialProps: { value: initial },
  });
}

async function advance(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

describe('useDebouncedValue', () => {
  it('devuelve el primer valor al instante', async () => {
    const { result } = await setUp('pollo');
    expect(result.current).toBe('pollo');
  });

  it('un valor nuevo solo llega pasado el retraso', async () => {
    const { result, rerender } = await setUp('');
    await rerender({ value: 'pollo' });

    expect(result.current).toBe('');
    await advance(249);
    expect(result.current).toBe('');
    await advance(1);
    expect(result.current).toBe('pollo');
  });

  it('cada cambio reinicia la espera: solo llega el último', async () => {
    const { result, rerender } = await setUp('');
    await rerender({ value: 'p' });
    await advance(200);
    await rerender({ value: 'po' });
    await advance(200);
    await rerender({ value: 'pol' });
    expect(result.current).toBe('');

    await advance(250);
    expect(result.current).toBe('pol');
  });

  it('volver al valor de antes cancela la espera', async () => {
    const { result, rerender } = await setUp('pollo');
    await rerender({ value: 'arroz' });
    await advance(100);
    await rerender({ value: 'pollo' });
    await advance(1000);

    expect(result.current).toBe('pollo');
    expect(jest.getTimerCount()).toBe(0);
  });

  it('al desmontar no deja ningún temporizador', async () => {
    // El contador global de `jest` incluye los temporizadores internos de React: se sigue el id del NUESTRO (el de 250 ms).
    const setSpy = jest.spyOn(globalThis, 'setTimeout');
    const clearSpy = jest.spyOn(globalThis, 'clearTimeout');
    const { rerender, unmount } = await setUp('');
    await rerender({ value: 'pollo' });

    const ours = setSpy.mock.calls.findIndex(([, delay]) => delay === 250);
    expect(ours).toBeGreaterThanOrEqual(0);
    const timerId = setSpy.mock.results[ours]?.value as unknown;
    expect(clearSpy).not.toHaveBeenCalledWith(timerId);

    await unmount();
    expect(clearSpy).toHaveBeenCalledWith(timerId);
    setSpy.mockRestore();
    clearSpy.mockRestore();
  });
});
