import { act, renderHook } from '@testing-library/react-native';

import { addLogSink, resetLogSinks, type LogRecord } from '@/core/logging';
import { sweepOrphanedLocalData } from '@/core/offline/runtime';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { useSweepOrphanedLocalData } from '../use-sweep-orphaned-local-data';

const sweep = jest.mocked(sweepOrphanedLocalData);

let records: LogRecord[] = [];
beforeEach(() => {
  useSessionStore.setState(LOADING_SESSION);
  sweep.mockReset().mockResolvedValue({ deleted: 0, kept: 0, failed: 0 });
  records = [];
  addLogSink((record) => records.push(record));
});
afterEach(() => {
  resetLogSinks();
});

describe('useSweepOrphanedLocalData', () => {
  it('no barre mientras no se sabe si hay sesión', async () => {
    await renderHook(() => useSweepOrphanedLocalData());
    expect(sweep).not.toHaveBeenCalled();
  });

  it('barre una vez al saberse que hay sesión, y la cuenta con sesión es la que NO se toca', async () => {
    await renderHook(() => useSweepOrphanedLocalData());

    await act(async () => {
      useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    });

    expect(sweep).toHaveBeenCalledTimes(1);
    const currentUser = sweep.mock.calls[0]?.[0];
    expect(currentUser?.()).toBe('cli-1');
  });

  it('sin sesión también barre (es el caso de la cuenta que se fue con la app parada) y no hay cuenta que respetar', async () => {
    await renderHook(() => useSweepOrphanedLocalData());

    await act(async () => {
      useSessionStore.getState().applySession(null);
    });

    expect(sweep).toHaveBeenCalledTimes(1);
    expect(sweep.mock.calls[0]?.[0]()).toBeNull();
  });

  it('la cuenta con sesión se lee en el momento de preguntar: quien entra mientras se barre queda a salvo', async () => {
    await renderHook(() => useSweepOrphanedLocalData());
    await act(async () => {
      useSessionStore.getState().applySession(null);
    });
    const currentUser = sweep.mock.calls[0]?.[0];
    expect(currentUser?.()).toBeNull();

    await act(async () => {
      useSessionStore.getState().applySession(fakeAuthSession('cli-2'));
    });

    expect(currentUser?.()).toBe('cli-2');
  });

  it('solo barre UNA vez por arranque, aunque la sesión cambie después', async () => {
    await renderHook(() => useSweepOrphanedLocalData());
    await act(async () => {
      useSessionStore.getState().applySession(null);
    });
    await act(async () => {
      useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    });
    await act(async () => {
      useSessionStore.getState().applySession(null);
    });

    expect(sweep).toHaveBeenCalledTimes(1);
  });

  it('un estado «failed» (la app no arrancó) no barre', async () => {
    await renderHook(() => useSweepOrphanedLocalData());

    await act(async () => {
      useSessionStore.getState().markFailed('sin cliente');
    });

    expect(sweep).not.toHaveBeenCalled();
  });

  it('un fallo del barrido se registra y no rompe la app', async () => {
    sweep.mockRejectedValue(new Error('disco lleno'));
    await renderHook(() => useSweepOrphanedLocalData());

    await act(async () => {
      useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
    });

    expect(records.find((r) => r.event === 'local_data.sweep_failed')?.level).toBe('warn');
  });
});
