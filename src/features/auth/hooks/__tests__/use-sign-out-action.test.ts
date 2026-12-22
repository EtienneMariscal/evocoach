import { act, renderHook } from '@testing-library/react-native';

import '@/core/i18n';
import { addLogSink, resetLogSinks, type LogRecord } from '@/core/logging';
import { useToastStore } from '@/features/feedback/hooks/toast-store';

import { authRepository } from '../../data/auth-repository';
import type { AuthResult } from '../../domain/auth-result';
import { useSignOutAction } from '../use-sign-out-action';

jest.mock('../../data/auth-repository', () => ({
  authRepository: { signOut: jest.fn() },
}));

const repo = jest.mocked(authRepository);
const OK: AuthResult = { ok: true };

let records: LogRecord[] = [];
beforeEach(() => {
  repo.signOut.mockReset().mockResolvedValue(OK);
  useToastStore.setState({ toast: null });
  records = [];
  addLogSink((record) => records.push(record));
});
afterEach(() => {
  resetLogSinks();
});

describe('useSignOutAction', () => {
  it('cierra la sesión y no hace nada más si no se pide', async () => {
    const { result } = await renderHook(() => useSignOutAction());

    await act(async () => {
      await result.current.run();
    });

    expect(repo.signOut).toHaveBeenCalledTimes(1);
    expect(useToastStore.getState().toast).toBeNull();
  });

  it('con la sesión cerrada ejecuta afterSignOut, y DESPUÉS de cerrarla', async () => {
    const order: string[] = [];
    repo.signOut.mockImplementation(() => {
      order.push('signOut');
      return Promise.resolve(OK);
    });
    const { result } = await renderHook(() => useSignOutAction());

    await act(async () => {
      await result.current.run({
        afterSignOut: () => {
          order.push('afterSignOut');
        },
      });
    });

    expect(order).toEqual(['signOut', 'afterSignOut']);
  });

  it('si cerrar la sesión falla avisa con «Reintentar» y NO ejecuta afterSignOut', async () => {
    repo.signOut.mockResolvedValueOnce({ ok: false, error: 'network' });
    const afterSignOut = jest.fn();
    const { result } = await renderHook(() => useSignOutAction());

    await act(async () => {
      await result.current.run({ afterSignOut });
    });

    expect(useToastStore.getState().toast?.messageKey).toBe('errors:network');
    expect(afterSignOut).not.toHaveBeenCalled();
  });

  it('«Reintentar» repite el cierre CON el mismo afterSignOut, que corre cuando por fin sale bien', async () => {
    repo.signOut.mockResolvedValueOnce({ ok: false, error: 'network' });
    const afterSignOut = jest.fn();
    const { result } = await renderHook(() => useSignOutAction());
    await act(async () => {
      await result.current.run({ afterSignOut });
    });

    await act(async () => {
      useToastStore.getState().toast?.onRetry?.();
    });

    expect(repo.signOut).toHaveBeenCalledTimes(2);
    expect(afterSignOut).toHaveBeenCalledTimes(1);
  });

  it('beforeSignOut corre ANTES de cerrar la sesión', async () => {
    const order: string[] = [];
    repo.signOut.mockImplementation(() => {
      order.push('signOut');
      return Promise.resolve(OK);
    });
    const { result } = await renderHook(() => useSignOutAction());

    await act(async () => {
      await result.current.run({
        beforeSignOut: () => {
          order.push('beforeSignOut');
        },
      });
    });

    expect(order).toEqual(['beforeSignOut', 'signOut']);
  });

  it('un beforeSignOut que falla se registra (sin su mensaje) y NO impide cerrar la sesión', async () => {
    const { result } = await renderHook(() => useSignOutAction());

    await act(async () => {
      await result.current.run({
        beforeSignOut: () => Promise.reject(new Error('token de Ana')),
      });
    });

    expect(repo.signOut).toHaveBeenCalledTimes(1);
    expect(useToastStore.getState().toast).toBeNull();
    const record = records.find((r) => r.event === 'auth.before_sign_out_failed');
    expect(record?.level).toBe('warn');
    expect(JSON.stringify(record)).not.toMatch(/Ana/);
  });

  it('si cerrar la sesión falla, «Reintentar» vuelve a pasar por beforeSignOut y por signOut', async () => {
    repo.signOut.mockResolvedValueOnce({ ok: false, error: 'network' });
    const beforeSignOut = jest.fn();
    const { result } = await renderHook(() => useSignOutAction());
    await act(async () => {
      await result.current.run({ beforeSignOut });
    });

    await act(async () => {
      useToastStore.getState().toast?.onRetry?.();
    });

    expect(beforeSignOut).toHaveBeenCalledTimes(2);
    expect(repo.signOut).toHaveBeenCalledTimes(2);
  });

  it('un afterSignOut que falla se registra (sin su mensaje) y no enseña ningún aviso', async () => {
    const { result } = await renderHook(() => useSignOutAction());

    await act(async () => {
      await result.current.run({
        afterSignOut: () => Promise.reject(new Error('peso 72,5 kg de Ana')),
      });
    });

    expect(useToastStore.getState().toast).toBeNull();
    const record = records.find((r) => r.event === 'auth.after_sign_out_failed');
    expect(record?.level).toBe('warn');
    expect(JSON.stringify(record)).not.toMatch(/Ana|72,5/);
  });
});
