import { getSupabase } from '@/core/supabase';

import { authRepository } from '../auth-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

const mockGetSupabase = jest.mocked(getSupabase);

/** Un `auth` de Supabase de mentira: cada método resuelve lo que la prueba pone en `reply`. */
type Reply = { error: { name?: string; code?: string; status?: number; message?: string } | null };
let reply: Reply;
let auth: Record<string, jest.Mock>;

beforeEach(() => {
  reply = { error: null };
  const answer = () => Promise.resolve(reply);
  auth = {
    signUp: jest.fn(answer),
    verifyOtp: jest.fn(answer),
    resend: jest.fn(answer),
    signInWithPassword: jest.fn(answer),
    resetPasswordForEmail: jest.fn(answer),
    updateUser: jest.fn(answer),
    signOut: jest.fn(answer),
  };
  mockGetSupabase
    .mockReset()
    .mockReturnValue({ auth } as unknown as ReturnType<typeof getSupabase>);
});

const ok = { ok: true };

describe('authRepository: qué pide a Supabase', () => {
  it('signUp manda el correo normalizado y la contraseña tal cual', async () => {
    await expect(authRepository.signUp('  Ana@Example.COM ', ' clave larga 1 ')).resolves.toEqual(
      ok,
    );

    expect(auth.signUp).toHaveBeenCalledWith({
      email: 'ana@example.com',
      password: ' clave larga 1 ',
    });
  });

  it('verifySignupCode verifica con el tipo «signup»', async () => {
    await authRepository.verifySignupCode('Ana@Example.com', '123456');

    expect(auth.verifyOtp).toHaveBeenCalledWith({
      email: 'ana@example.com',
      token: '123456',
      type: 'signup',
    });
  });

  it('resendSignupCode reenvía el del alta', async () => {
    await authRepository.resendSignupCode('Ana@Example.com');

    expect(auth.resend).toHaveBeenCalledWith({ email: 'ana@example.com', type: 'signup' });
  });

  it('signIn entra con correo y contraseña', async () => {
    await authRepository.signIn(' Ana@Example.com', 'clave');

    expect(auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'ana@example.com',
      password: 'clave',
    });
  });

  it('requestPasswordReset pide el código de recuperación', async () => {
    await authRepository.requestPasswordReset('Ana@Example.com');

    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('ana@example.com');
  });

  it('verifyRecoveryCode verifica con el tipo «recovery»', async () => {
    await authRepository.verifyRecoveryCode('Ana@Example.com', '654321');

    expect(auth.verifyOtp).toHaveBeenCalledWith({
      email: 'ana@example.com',
      token: '654321',
      type: 'recovery',
    });
  });

  it('updatePassword cambia la contraseña de la sesión abierta', async () => {
    await authRepository.updatePassword('otra clave larga');

    expect(auth.updateUser).toHaveBeenCalledWith({ password: 'otra clave larga' });
  });

  it('signOut cierra la sesión', async () => {
    await expect(authRepository.signOut()).resolves.toEqual(ok);

    expect(auth.signOut).toHaveBeenCalledTimes(1);
  });
});

describe('authRepository: qué devuelve', () => {
  it('un error de Supabase se reduce a un código de la app', async () => {
    reply = { error: { code: 'invalid_credentials', status: 400 } };

    await expect(authRepository.signIn('a@b.es', 'x')).resolves.toEqual({
      ok: false,
      error: 'invalid_credentials',
    });
  });

  it('nunca repite el mensaje del servidor', async () => {
    reply = { error: { code: 'weak_password', message: 'Password for ana@example.com is weak' } };

    const result = await authRepository.signUp('ana@example.com', 'corta');

    expect(JSON.stringify(result)).not.toContain('ana@example.com');
    expect(result).toEqual({ ok: false, error: 'weak_password' });
  });

  it('una llamada que lanza no tira la pantalla: es «unknown»', async () => {
    auth.signUp?.mockRejectedValueOnce(new Error('boom con ana@example.com'));

    const result = await authRepository.signUp('ana@example.com', 'clave larga 1');

    expect(result).toEqual({ ok: false, error: 'unknown' });
  });

  it('un `fetch` roto que lanza es «network»', async () => {
    auth.signUp?.mockRejectedValueOnce(new TypeError('Network request failed'));

    const result = await authRepository.signUp('ana@example.com', 'clave larga 1');

    expect(result).toEqual({ ok: false, error: 'network' });
  });

  it('un fallo del servidor de Auth es «server»', async () => {
    reply = { error: { code: 'unexpected_failure', status: 500 } };

    await expect(authRepository.signIn('a@b.es', 'x')).resolves.toEqual({
      ok: false,
      error: 'server',
    });
  });

  it('si no se puede crear el cliente (entorno mal configurado) tampoco lanza', async () => {
    mockGetSupabase.mockImplementation(() => {
      throw new Error('entorno');
    });

    await expect(authRepository.signIn('a@b.es', 'x')).resolves.toEqual({
      ok: false,
      error: 'unknown',
    });
  });
});
