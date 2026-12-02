import { act, renderHook } from '@testing-library/react-native';

import { authRepository } from '../../data/auth-repository';
import type { AuthResult } from '../../domain/auth-result';
import { useRecoveryStore } from '../recovery-store';
import {
  useRequestPasswordReset,
  useResetPassword,
  useSignIn,
  useSignOut,
  useSignUp,
  useVerifySignupCode,
} from '../use-auth-actions';

jest.mock('../../data/auth-repository', () => ({
  authRepository: {
    signUp: jest.fn(),
    verifySignupCode: jest.fn(),
    resendSignupCode: jest.fn(),
    signIn: jest.fn(),
    requestPasswordReset: jest.fn(),
    verifyRecoveryCode: jest.fn(),
    updatePassword: jest.fn(),
    signOut: jest.fn(),
  },
}));

const repo = jest.mocked(authRepository);
const OK: AuthResult = { ok: true };
const fail = (error: Extract<AuthResult, { ok: false }>['error']): AuthResult => ({
  ok: false,
  error,
});

beforeEach(() => {
  for (const method of Object.values(repo)) {
    method.mockReset().mockResolvedValue(OK);
  }
  useRecoveryStore.setState({ pending: false });
});

describe('acciones sencillas', () => {
  it('useSignUp crea la cuenta con el correo y la contraseña del formulario', async () => {
    const { result } = await renderHook(() => useSignUp());

    await act(async () => {
      await result.current.run({ email: 'a@b.es', password: 'clave larga 1' });
    });

    expect(repo.signUp).toHaveBeenCalledWith('a@b.es', 'clave larga 1');
  });

  it('useVerifySignupCode verifica el código para el correo de la pantalla', async () => {
    const { result } = await renderHook(() => useVerifySignupCode('a@b.es'));

    await act(async () => {
      await result.current.run('123456');
    });

    expect(repo.verifySignupCode).toHaveBeenCalledWith('a@b.es', '123456');
  });

  it('useRequestPasswordReset pide el código para ese correo', async () => {
    const { result } = await renderHook(() => useRequestPasswordReset());

    await act(async () => {
      await result.current.run('a@b.es');
    });

    expect(repo.requestPasswordReset).toHaveBeenCalledWith('a@b.es');
  });

  it('useSignOut cierra la sesión', async () => {
    const { result } = await renderHook(() => useSignOut());

    await act(async () => {
      await result.current.run();
    });

    expect(repo.signOut).toHaveBeenCalledTimes(1);
  });
});

describe('useSignIn', () => {
  it('con las credenciales buenas solo entra', async () => {
    const { result } = await renderHook(() => useSignIn());

    await act(async () => {
      await result.current.run({ email: 'a@b.es', password: 'clave' });
    });

    expect(repo.signIn).toHaveBeenCalledWith('a@b.es', 'clave');
    expect(repo.resendSignupCode).not.toHaveBeenCalled();
    expect(result.current.error).toBeNull();
  });

  it('si el correo no está verificado, pide otro código y avisa del fallo', async () => {
    repo.signIn.mockResolvedValue(fail('email_not_confirmed'));
    const { result } = await renderHook(() => useSignIn());

    let outcome: AuthResult = OK;
    await act(async () => {
      outcome = await result.current.run({ email: 'a@b.es', password: 'clave' });
    });

    expect(repo.resendSignupCode).toHaveBeenCalledWith('a@b.es');
    expect(outcome).toEqual(fail('email_not_confirmed'));
  });

  it('con otro fallo no manda ningún correo', async () => {
    repo.signIn.mockResolvedValue(fail('invalid_credentials'));
    const { result } = await renderHook(() => useSignIn());

    await act(async () => {
      await result.current.run({ email: 'a@b.es', password: 'mala' });
    });

    expect(repo.resendSignupCode).not.toHaveBeenCalled();
    expect(result.current.error).toBe('invalid_credentials');
  });

  it('un fallo al reenviar el código no cambia el resultado del acceso', async () => {
    repo.signIn.mockResolvedValue(fail('email_not_confirmed'));
    repo.resendSignupCode.mockResolvedValue(fail('rate_limited'));
    const { result } = await renderHook(() => useSignIn());

    await act(async () => {
      await result.current.run({ email: 'a@b.es', password: 'clave' });
    });

    expect(result.current.error).toBe('email_not_confirmed');
  });
});

describe('useResetPassword', () => {
  const values = { code: '123456', password: 'clave nueva larga' };

  it('verifica el código y cambia la contraseña, con la marca de recuperación puesta mientras tanto', async () => {
    let pendingDuringUpdate: boolean | undefined;
    repo.updatePassword.mockImplementation(() => {
      pendingDuringUpdate = useRecoveryStore.getState().pending;
      return Promise.resolve(OK);
    });
    const { result } = await renderHook(() => useResetPassword('a@b.es'));

    await act(async () => {
      await result.current.run(values);
    });

    expect(repo.verifyRecoveryCode).toHaveBeenCalledWith('a@b.es', '123456');
    expect(repo.updatePassword).toHaveBeenCalledWith('clave nueva larga');
    expect(pendingDuringUpdate).toBe(true);
    expect(useRecoveryStore.getState().pending).toBe(false);
  });

  it('con un código malo no cambia nada y quita la marca', async () => {
    repo.verifyRecoveryCode.mockResolvedValue(fail('invalid_code'));
    const { result } = await renderHook(() => useResetPassword('a@b.es'));

    await act(async () => {
      await result.current.run(values);
    });

    expect(repo.updatePassword).not.toHaveBeenCalled();
    expect(result.current.error).toBe('invalid_code');
    expect(result.current.verified).toBe(false);
    expect(useRecoveryStore.getState().pending).toBe(false);
  });

  it('si el código valió y la contraseña se rechaza, mantiene la marca y el reintento no vuelve a verificar', async () => {
    repo.updatePassword.mockResolvedValueOnce(fail('weak_password'));
    const { result } = await renderHook(() => useResetPassword('a@b.es'));

    await act(async () => {
      await result.current.run(values);
    });
    expect(result.current.verified).toBe(true);
    expect(result.current.error).toBe('weak_password');
    expect(useRecoveryStore.getState().pending).toBe(true);

    await act(async () => {
      await result.current.run({ ...values, password: 'otra clave nueva larga' });
    });

    expect(repo.verifyRecoveryCode).toHaveBeenCalledTimes(1);
    expect(repo.updatePassword).toHaveBeenLastCalledWith('otra clave nueva larga');
    expect(useRecoveryStore.getState().pending).toBe(false);
  });

  it('al salir de la pantalla con la contraseña sin cambiar, no deja la marca puesta', async () => {
    repo.updatePassword.mockResolvedValueOnce(fail('weak_password'));
    const { result, unmount } = await renderHook(() => useResetPassword('a@b.es'));
    await act(async () => {
      await result.current.run(values);
    });
    expect(useRecoveryStore.getState().pending).toBe(true);

    await unmount();

    expect(useRecoveryStore.getState().pending).toBe(false);
  });
});
