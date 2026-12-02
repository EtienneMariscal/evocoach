import { act, renderHook } from '@testing-library/react-native';

import type { AuthResult } from '../../domain/auth-result';
import { useAuthAction } from '../use-auth-action';

/** Una acción cuya respuesta decide la prueba, cuando quiere. */
function deferredAction() {
  let finish: (result: AuthResult) => void = () => undefined;
  const action = jest.fn(
    (_value: string) =>
      new Promise<AuthResult>((resolve) => {
        finish = resolve;
      }),
  );
  return { action, finish: (result: AuthResult) => finish(result) };
}

describe('useAuthAction', () => {
  it('empieza sin esperar y sin error', async () => {
    const { result } = await renderHook(() => useAuthAction(deferredAction().action));

    expect(result.current.pending).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it('está pendiente mientras la acción no termina y devuelve su resultado', async () => {
    const { action, finish } = deferredAction();
    const { result } = await renderHook(() => useAuthAction(action));

    let outcome: Promise<AuthResult> = Promise.resolve({ ok: true });
    await act(async () => {
      outcome = result.current.run('dato');
    });
    expect(result.current.pending).toBe(true);
    expect(action).toHaveBeenCalledWith('dato');

    await act(async () => {
      finish({ ok: true });
    });

    await expect(outcome).resolves.toEqual({ ok: true });
    expect(result.current.pending).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it('guarda el código del fallo, y una nueva acción lo borra', async () => {
    const action = jest
      .fn<Promise<AuthResult>, [string]>()
      .mockResolvedValueOnce({ ok: false, error: 'invalid_credentials' })
      .mockResolvedValueOnce({ ok: true });
    const { result } = await renderHook(() => useAuthAction(action));

    await act(async () => {
      await result.current.run('a');
    });
    expect(result.current.error).toBe('invalid_credentials');

    await act(async () => {
      await result.current.run('b');
    });
    expect(result.current.error).toBeNull();
  });

  it('si la pantalla ya no está cuando termina, devuelve el resultado sin tocar el estado', async () => {
    const { action, finish } = deferredAction();
    const { result, unmount } = await renderHook(() => useAuthAction(action));
    let outcome: Promise<AuthResult> = Promise.resolve({ ok: true });
    await act(async () => {
      outcome = result.current.run('dato');
    });

    await unmount();
    const errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await act(async () => {
      finish({ ok: false, error: 'network' });
    });

    await expect(outcome).resolves.toEqual({ ok: false, error: 'network' });
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});
