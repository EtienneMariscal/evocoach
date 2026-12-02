import {
  LOADING_SESSION,
  SIGNED_OUT_SESSION,
  failedSession,
  resolveSession,
  type SessionState,
} from '../session-state';

const ana = { user: { id: 'u-1', email: 'ana@example.com' } };

describe('resolveSession', () => {
  it('sin sesión pasa de cargando a sin sesión', () => {
    expect(resolveSession(LOADING_SESSION, null)).toEqual({ status: 'signed-out', user: null });
  });

  it('con sesión pasa a con sesión, con solo el id y el correo', () => {
    const state = resolveSession(LOADING_SESSION, {
      ...ana,
      access_token: 'secreto',
      refresh_token: 'otro-secreto',
    } as typeof ana);

    expect(state).toEqual({ status: 'signed-in', user: { id: 'u-1', email: 'ana@example.com' } });
    expect(JSON.stringify(state)).not.toContain('secreto');
  });

  it('un usuario sin correo se guarda con correo null', () => {
    expect(resolveSession(LOADING_SESSION, { user: { id: 'u-1' } })).toEqual({
      status: 'signed-in',
      user: { id: 'u-1', email: null },
    });
    expect(resolveSession(LOADING_SESSION, { user: { id: 'u-1', email: null } }).user).toEqual({
      id: 'u-1',
      email: null,
    });
  });

  it('la renovación del token del mismo usuario devuelve el mismo objeto', () => {
    const signedIn = resolveSession(LOADING_SESSION, ana);
    expect(resolveSession(signedIn, { user: { ...ana.user } })).toBe(signedIn);
  });

  it('cambiar el correo es un cambio', () => {
    const signedIn = resolveSession(LOADING_SESSION, ana);
    const next = resolveSession(signedIn, { user: { id: 'u-1', email: 'nuevo@example.com' } });

    expect(next).not.toBe(signedIn);
    expect(next.user?.email).toBe('nuevo@example.com');
  });

  it('otro usuario es un cambio', () => {
    const signedIn = resolveSession(LOADING_SESSION, ana);
    const next = resolveSession(signedIn, { user: { id: 'u-2', email: 'ana@example.com' } });

    expect(next).not.toBe(signedIn);
    expect(next.user?.id).toBe('u-2');
  });

  it('cerrar sesión desde con sesión pasa a sin sesión', () => {
    const signedIn = resolveSession(LOADING_SESSION, ana);
    expect(resolveSession(signedIn, null)).toEqual({ status: 'signed-out', user: null });
  });

  it('ya sin sesión, otro aviso de «sin sesión» devuelve el mismo objeto', () => {
    expect(resolveSession(SIGNED_OUT_SESSION, null)).toBe(SIGNED_OUT_SESSION);
  });

  it('iniciar sesión desde sin sesión pasa a con sesión', () => {
    expect(resolveSession(SIGNED_OUT_SESSION, ana).status).toBe('signed-in');
  });

  it('el estado fallido guarda el motivo y no tiene usuario', () => {
    const failed: SessionState = failedSession('falta la configuración');
    expect(failed).toEqual({ status: 'failed', user: null, reason: 'falta la configuración' });
  });
});
