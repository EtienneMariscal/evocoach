import { createSessionRefresher, type SessionRenewer } from '../session-refresher';

const refresherWith = (refresh: SessionRenewer['refreshSession']) =>
  createSessionRefresher({ refreshSession: refresh });

describe('createSessionRefresher', () => {
  it('renewed: la renovación da una sesión', async () => {
    const refresh = refresherWith(() =>
      Promise.resolve({ data: { session: { access_token: 'x' } }, error: null }),
    );
    expect(await refresh()).toBe('renewed');
  });

  it('expired: la renovación sale bien pero sin sesión', async () => {
    const refresh = refresherWith(() => Promise.resolve({ data: { session: null }, error: null }));
    expect(await refresh()).toBe('expired');
  });

  it('expired: el servidor rechaza el token de renovación (sesión revocada o caducada del todo)', async () => {
    const refresh = refresherWith(() =>
      Promise.resolve({
        data: { session: null },
        error: {
          name: 'AuthApiError',
          __isAuthError: true,
          status: 400,
          code: 'refresh_token_not_found',
          message: 'Invalid Refresh Token',
        },
      }),
    );
    expect(await refresh()).toBe('expired');
  });

  it('offline: un fallo de red al preguntar no es culpa de la sesión', async () => {
    const refresh = refresherWith(() => Promise.reject(new TypeError('Network request failed')));
    expect(await refresh()).toBe('offline');
  });

  it('offline: un fallo del servidor (5xx) tampoco pausa la cola', async () => {
    const refresh = refresherWith(() =>
      Promise.resolve({
        data: { session: null },
        error: { name: 'AuthRetryableFetchError', __isAuthError: true, status: 503, message: 'x' },
      }),
    );
    expect(await refresh()).toBe('offline');
  });

  it('offline: un fallo que no se reconoce espera, no pide una contraseña', async () => {
    const refresh = refresherWith(() => Promise.reject(new Error('algo raro')));
    expect(await refresh()).toBe('offline');
  });

  it('nunca lanza', async () => {
    const refresh = refresherWith(() => {
      throw new Error('síncrono');
    });
    await expect(refresh()).resolves.toBe('offline');
  });
});
