import { act, renderHook } from '@testing-library/react-native';

import { LOADING_SESSION } from '../../domain/session-state';
import { fakeAuthSession } from '../../testing/fake-auth-client';
import { useSessionStore } from '../session-store';
import { useBootFailureReason, useSessionStatus, useSessionUser } from '../use-session';

beforeEach(() => {
  useSessionStore.setState(LOADING_SESSION);
});

describe('useSessionStore', () => {
  it('empieza cargando y sin usuario', () => {
    expect(useSessionStore.getState()).toMatchObject({ status: 'loading', user: null });
  });

  it('el primer estado de la app, sin reiniciar nada, es «cargando»', () => {
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports -- un módulo nuevo, para ver el estado inicial de verdad
      const fresh = require('../session-store') as { useSessionStore: typeof useSessionStore };

      expect(fresh.useSessionStore.getState()).toMatchObject({ status: 'loading', user: null });
    });
  });

  it('applySession con sesión pasa a con sesión sin guardar los tokens', () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));

    const state = useSessionStore.getState();
    expect(state.status).toBe('signed-in');
    expect(state.user).toEqual({ id: 'u-1', email: 'ana@example.com' });
    expect(JSON.stringify(state)).not.toContain('access-u-1');
    expect(JSON.stringify(state)).not.toContain('refresh-u-1');
  });

  it('applySession(null) pasa a sin sesión', () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    useSessionStore.getState().applySession(null);

    expect(useSessionStore.getState()).toMatchObject({ status: 'signed-out', user: null });
  });

  it('otro aviso de «sin sesión» estando ya sin sesión no avisa a nadie', () => {
    useSessionStore.getState().applySession(null);
    const listener = jest.fn();
    const unsubscribe = useSessionStore.subscribe(listener);

    useSessionStore.getState().applySession(null);

    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('la renovación del token del mismo usuario no avisa a nadie', () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    const listener = jest.fn();
    const unsubscribe = useSessionStore.subscribe(listener);

    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));

    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('un cambio real sí avisa, una vez', () => {
    const listener = jest.fn();
    const unsubscribe = useSessionStore.subscribe(listener);

    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    useSessionStore.getState().applySession(fakeAuthSession('u-2'));

    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it('restoreSession fija la sesión guardada mientras se está cargando', () => {
    useSessionStore.getState().restoreSession({ user: { id: 'u-1', email: null } });

    expect(useSessionStore.getState()).toMatchObject({
      status: 'signed-in',
      user: { id: 'u-1', email: null },
    });
  });

  it('restoreSession(null) pasa de cargando a sin sesión', () => {
    useSessionStore.getState().restoreSession(null);

    expect(useSessionStore.getState().status).toBe('signed-out');
  });

  it('restoreSession no pisa lo que Supabase ya ha avisado (manda lo más reciente)', () => {
    useSessionStore.getState().applySession(null);
    useSessionStore.getState().restoreSession(fakeAuthSession('u-1'));

    expect(useSessionStore.getState().status).toBe('signed-out');

    useSessionStore.getState().applySession(fakeAuthSession('u-2'));
    useSessionStore.getState().restoreSession(fakeAuthSession('u-1'));
    expect(useSessionStore.getState().user?.id).toBe('u-2');
  });

  it('markFailed guarda el motivo', () => {
    useSessionStore.getState().markFailed('falta EXPO_PUBLIC_SUPABASE_URL');

    expect(useSessionStore.getState()).toMatchObject({
      status: 'failed',
      user: null,
      reason: 'falta EXPO_PUBLIC_SUPABASE_URL',
    });
  });
});

describe('salir de «fallida»', () => {
  it('no deja el motivo anterior en el estado nuevo', () => {
    useSessionStore.getState().markFailed('motivo');

    useSessionStore.getState().applySession(fakeAuthSession('u-1'));

    expect(useSessionStore.getState()).not.toHaveProperty('reason');
    expect(typeof useSessionStore.getState().applySession).toBe('function');
  });
});

describe('selectores', () => {
  it('useSessionStatus y useSessionUser siguen al store', async () => {
    const status = await renderHook(() => useSessionStatus());
    const user = await renderHook(() => useSessionUser());
    expect(status.result.current).toBe('loading');
    expect(user.result.current).toBeNull();

    await act(async () => {
      useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    });

    expect(status.result.current).toBe('signed-in');
    expect(user.result.current).toEqual({ id: 'u-1', email: 'ana@example.com' });
  });

  it('useBootFailureReason solo devuelve motivo cuando ha fallado', async () => {
    const reason = await renderHook(() => useBootFailureReason());
    expect(reason.result.current).toBeNull();

    await act(async () => {
      useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    });
    expect(reason.result.current).toBeNull();

    await act(async () => {
      useSessionStore.getState().markFailed('motivo');
    });
    expect(reason.result.current).toBe('motivo');
  });
});
