import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import '@/core/i18n';
import { mockNativeSettings, renderThemed } from '@/ui/test-utils';

import { authRepository } from '../../data/auth-repository';
import type { AuthResult } from '../../domain/auth-result';
import { useRecoveryStore } from '../../hooks/recovery-store';
import { ForgotPasswordScreen } from '../ForgotPasswordScreen';
import { LoginScreen } from '../LoginScreen';
import { RegisterScreen } from '../RegisterScreen';
import { ResetPasswordScreen } from '../ResetPasswordScreen';
import { VerifyCodeScreen } from '../VerifyCodeScreen';

const mockRedirect = jest.fn();
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();
let mockParams: Record<string, string> = {};

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: mockBack }),
  useLocalSearchParams: () => mockParams,
  Redirect: ({ href }: { href: string }) => {
    mockRedirect(href);
    return null;
  },
}));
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

const EMAIL = 'ana@example.com';
const PASSWORD = 'una clave bien larga';

beforeEach(() => {
  mockNativeSettings();
  mockRedirect.mockReset();
  mockPush.mockReset();
  mockReplace.mockReset();
  mockBack.mockReset();
  mockParams = {};
  useRecoveryStore.setState({ pending: false });
  for (const method of Object.values(repo)) {
    method.mockReset().mockResolvedValue(OK);
  }
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

const type = (label: string, value: string) =>
  fireEvent.changeText(screen.getByLabelText(label), value);
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

describe('LoginScreen', () => {
  it('enseña los campos y las acciones, y la contraseña oculta', async () => {
    await renderThemed(<LoginScreen />);

    expect(screen.getByRole('header', { name: 'Inicia sesión' })).toBeTruthy();
    expect(screen.getByLabelText('Correo electrónico')).toBeTruthy();
    expect(screen.getByLabelText('Contraseña').props.secureTextEntry).toBe(true);
    for (const name of [
      'Entrar',
      'He olvidado mi contraseña',
      'Crear una cuenta',
      'Ayuda y contacto',
    ]) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
  });

  it('el botón «Mostrar contraseña» enseña lo escrito y vuelve a ocultarlo', async () => {
    await renderThemed(<LoginScreen />);

    await press('Mostrar contraseña');
    expect(screen.getByLabelText('Contraseña').props.secureTextEntry).toBe(false);

    await press('Ocultar contraseña');
    expect(screen.getByLabelText('Contraseña').props.secureTextEntry).toBe(true);
  });

  it('con el formulario vacío avisa de cada campo y no llama al servidor', async () => {
    await renderThemed(<LoginScreen />);

    await press('Entrar');

    expect(
      await screen.findByText('Escribe un correo válido, por ejemplo nombre@correo.com.'),
    ).toBeTruthy();
    expect(screen.getByText('Escribe tu contraseña.')).toBeTruthy();
    expect(repo.signIn).not.toHaveBeenCalled();
  });

  it('entra con lo escrito', async () => {
    await renderThemed(<LoginScreen />);
    await type('Correo electrónico', ` ${EMAIL} `);
    await type('Contraseña', PASSWORD);

    await press('Entrar');

    await waitFor(() => {
      expect(repo.signIn).toHaveBeenCalledWith(EMAIL, PASSWORD);
    });
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('con credenciales malas enseña el texto del error, no el del servidor', async () => {
    repo.signIn.mockResolvedValue(fail('invalid_credentials'));
    await renderThemed(<LoginScreen />);
    await type('Correo electrónico', EMAIL);
    await type('Contraseña', 'mala');

    await press('Entrar');

    expect(await screen.findByText('El correo o la contraseña no son correctos.')).toBeTruthy();
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('con el correo sin verificar lleva a la pantalla del código', async () => {
    repo.signIn.mockResolvedValue(fail('email_not_confirmed'));
    await renderThemed(<LoginScreen />);
    await type('Correo electrónico', EMAIL);
    await type('Contraseña', PASSWORD);

    await press('Entrar');

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/verify-code',
        params: { email: EMAIL },
      });
    });
    expect(repo.resendSignupCode).toHaveBeenCalledWith(EMAIL);
  });

  it('los enlaces llevan a recuperar la contraseña y a crear la cuenta', async () => {
    await renderThemed(<LoginScreen />);

    await press('He olvidado mi contraseña');
    await press('Crear una cuenta');

    expect(mockPush).toHaveBeenNthCalledWith(1, '/forgot-password');
    expect(mockPush).toHaveBeenNthCalledWith(2, '/register');
  });
});

describe('RegisterScreen', () => {
  it('avisa si la contraseña es corta y no crea la cuenta', async () => {
    await renderThemed(<RegisterScreen />);
    await type('Correo electrónico', EMAIL);
    await type('Contraseña', 'corta');

    await press('Crear cuenta');

    expect(await screen.findByText('La contraseña es demasiado corta.')).toBeTruthy();
    expect(repo.signUp).not.toHaveBeenCalled();
  });

  it('deja leer la política de privacidad antes de crear la cuenta (T9.8)', async () => {
    await renderThemed(<RegisterScreen />);

    expect(screen.getByRole('button', { name: 'Política de privacidad' })).toBeEnabled();
  });

  it('dice la longitud mínima bajo el campo', async () => {
    await renderThemed(<RegisterScreen />);

    expect(screen.getByText(/Al menos 10 caracteres/)).toBeTruthy();
  });

  it('crea la cuenta y lleva a verificar el correo', async () => {
    await renderThemed(<RegisterScreen />);
    await type('Correo electrónico', EMAIL);
    await type('Contraseña', PASSWORD);

    await press('Crear cuenta');

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/verify-code',
        params: { email: EMAIL },
      });
    });
    expect(repo.signUp).toHaveBeenCalledWith(EMAIL, PASSWORD);
  });

  it('si el servidor rechaza el alta, se queda y enseña el fallo', async () => {
    repo.signUp.mockResolvedValue(fail('weak_password'));
    await renderThemed(<RegisterScreen />);
    await type('Correo electrónico', EMAIL);
    await type('Contraseña', PASSWORD);

    await press('Crear cuenta');

    expect(
      await screen.findByText('La contraseña es demasiado débil. Prueba con una más larga.'),
    ).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('«Ya tengo cuenta» vuelve a entrar', async () => {
    await renderThemed(<RegisterScreen />);

    await press('Ya tengo cuenta');

    expect(mockReplace).toHaveBeenCalledWith('/login');
  });
});

describe('VerifyCodeScreen', () => {
  it('sin un correo válido en la ruta, vuelve a entrar', async () => {
    mockParams = { email: 'no es un correo' };

    await renderThemed(<VerifyCodeScreen />);

    expect(mockRedirect).toHaveBeenCalledWith('/login');
  });

  it('dice a qué correo se envió, sin afirmar que exista la cuenta', async () => {
    mockParams = { email: EMAIL };

    await renderThemed(<VerifyCodeScreen />);

    expect(
      screen.getByText(
        `Si ${EMAIL} es correcto, recibirás un código por correo. Caduca en 10 minutos.`,
      ),
    ).toBeTruthy();
  });

  it('el campo del código es numérico y admite hasta 10 dígitos', async () => {
    mockParams = { email: EMAIL };
    await renderThemed(<VerifyCodeScreen />);

    const field = screen.getByLabelText('Código de verificación');

    expect(field.props.maxLength).toBe(10);
    expect(field.props.keyboardType).toBe('number-pad');
  });

  it('rechaza un código de menos de 6 dígitos sin llamar al servidor', async () => {
    mockParams = { email: EMAIL };
    await renderThemed(<VerifyCodeScreen />);
    await type('Código de verificación', '123');

    await press('Verificar');

    expect(await screen.findByText('El código tiene entre 6 y 10 dígitos.')).toBeTruthy();
    expect(repo.verifySignupCode).not.toHaveBeenCalled();
  });

  it('verifica el código para ese correo', async () => {
    mockParams = { email: EMAIL };
    await renderThemed(<VerifyCodeScreen />);
    await type('Código de verificación', '123456');

    await press('Verificar');

    await waitFor(() => {
      expect(repo.verifySignupCode).toHaveBeenCalledWith(EMAIL, '123456');
    });
  });

  // Regresión: Supabase alojado manda por defecto códigos de 8 dígitos y la pantalla solo aceptaba 6.
  it('verifica un código de 8 dígitos, como los que manda Supabase alojado', async () => {
    mockParams = { email: EMAIL };
    await renderThemed(<VerifyCodeScreen />);
    await type('Código de verificación', '12345678');

    await press('Verificar');

    await waitFor(() => {
      expect(repo.verifySignupCode).toHaveBeenCalledWith(EMAIL, '12345678');
    });
  });

  it('con un código malo enseña el fallo', async () => {
    repo.verifySignupCode.mockResolvedValue(fail('invalid_code'));
    mockParams = { email: EMAIL };
    await renderThemed(<VerifyCodeScreen />);
    await type('Código de verificación', '000000');

    await press('Verificar');

    expect(
      await screen.findByText('El código no es correcto o ha caducado. Pide uno nuevo.'),
    ).toBeTruthy();
  });

  it('el reenvío espera 60 s, y luego reenvía y reinicia la espera', async () => {
    jest.useFakeTimers();
    mockParams = { email: EMAIL };
    await renderThemed(<VerifyCodeScreen />);
    const waiting = screen.getByRole('button', { name: 'Reenviar código en 60 s' });
    expect(waiting.props.accessibilityState.disabled).toBe(true);

    for (let second = 0; second < 60; second += 1) {
      await act(async () => {
        await jest.advanceTimersByTimeAsync(1000);
      });
    }
    const ready = screen.getByRole('button', { name: 'Reenviar código' });
    expect(ready.props.accessibilityState.disabled).toBe(false);

    await fireEvent.press(ready);

    await waitFor(() => {
      expect(repo.resendSignupCode).toHaveBeenCalledWith(EMAIL);
    });
    expect(await screen.findByText('Hemos enviado otro código.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reenviar código en 60 s' })).toBeTruthy();
  });

  it('«Cambiar de correo» vuelve atrás', async () => {
    mockParams = { email: EMAIL };
    await renderThemed(<VerifyCodeScreen />);

    await press('Cambiar de correo');

    expect(mockBack).toHaveBeenCalled();
  });
});

describe('ForgotPasswordScreen', () => {
  it('pide el código y lleva a la pantalla donde se usa', async () => {
    await renderThemed(<ForgotPasswordScreen />);
    await type('Correo electrónico', EMAIL);

    await press('Enviar código');

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith({
        pathname: '/reset-password',
        params: { email: EMAIL },
      });
    });
    expect(repo.requestPasswordReset).toHaveBeenCalledWith(EMAIL);
  });

  it('con un correo mal escrito no llama al servidor', async () => {
    await renderThemed(<ForgotPasswordScreen />);
    await type('Correo electrónico', 'ana@');

    await press('Enviar código');

    expect(
      await screen.findByText('Escribe un correo válido, por ejemplo nombre@correo.com.'),
    ).toBeTruthy();
    expect(repo.requestPasswordReset).not.toHaveBeenCalled();
  });

  it('si se piden demasiados códigos, enseña el límite y se queda', async () => {
    repo.requestPasswordReset.mockResolvedValue(fail('rate_limited'));
    await renderThemed(<ForgotPasswordScreen />);
    await type('Correo electrónico', EMAIL);

    await press('Enviar código');

    expect(
      await screen.findByText('Demasiados intentos. Espera un poco antes de volver a probar.'),
    ).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
  });
});

describe('ResetPasswordScreen', () => {
  it('sin un correo válido en la ruta, vuelve a entrar', async () => {
    mockParams = {};

    await renderThemed(<ResetPasswordScreen />);

    expect(mockRedirect).toHaveBeenCalledWith('/login');
  });

  it('cambia la contraseña con el código', async () => {
    mockParams = { email: EMAIL };
    await renderThemed(<ResetPasswordScreen />);
    await type('Código de verificación', '123456');
    await type('Contraseña nueva', PASSWORD);

    await press('Cambiar contraseña');

    await waitFor(() => {
      expect(repo.updatePassword).toHaveBeenCalledWith(PASSWORD);
    });
    expect(repo.verifyRecoveryCode).toHaveBeenCalledWith(EMAIL, '123456');
  });

  it('cambia la contraseña con un código de 8 dígitos', async () => {
    mockParams = { email: EMAIL };
    await renderThemed(<ResetPasswordScreen />);
    expect(screen.getByLabelText('Código de verificación').props.maxLength).toBe(10);
    await type('Código de verificación', '12345678');
    await type('Contraseña nueva', PASSWORD);

    await press('Cambiar contraseña');

    await waitFor(() => {
      expect(repo.updatePassword).toHaveBeenCalledWith(PASSWORD);
    });
    expect(repo.verifyRecoveryCode).toHaveBeenCalledWith(EMAIL, '12345678');
  });

  it('con un código malo enseña el fallo y sigue pidiendo el código', async () => {
    repo.verifyRecoveryCode.mockResolvedValue(fail('invalid_code'));
    mockParams = { email: EMAIL };
    await renderThemed(<ResetPasswordScreen />);
    await type('Código de verificación', '000000');
    await type('Contraseña nueva', PASSWORD);

    await press('Cambiar contraseña');

    expect(
      await screen.findByText('El código no es correcto o ha caducado. Pide uno nuevo.'),
    ).toBeTruthy();
    expect(screen.getByLabelText('Código de verificación')).toBeTruthy();
    expect(repo.updatePassword).not.toHaveBeenCalled();
  });

  it('si el código valió y la contraseña se rechaza, deja de pedir el código', async () => {
    repo.updatePassword.mockResolvedValueOnce(fail('same_password'));
    mockParams = { email: EMAIL };
    await renderThemed(<ResetPasswordScreen />);
    await type('Código de verificación', '123456');
    await type('Contraseña nueva', PASSWORD);

    await press('Cambiar contraseña');

    expect(
      await screen.findByText('La contraseña nueva tiene que ser distinta de la anterior.'),
    ).toBeTruthy();
    expect(screen.queryByLabelText('Código de verificación')).toBeNull();
    expect(screen.queryByRole('button', { name: /Reenviar código/ })).toBeNull();
  });

  it('puede reenviar el código antes de usarlo', async () => {
    jest.useFakeTimers();
    mockParams = { email: EMAIL };
    await renderThemed(<ResetPasswordScreen />);
    for (let second = 0; second < 60; second += 1) {
      await act(async () => {
        await jest.advanceTimersByTimeAsync(1000);
      });
    }

    await press('Reenviar código');

    await waitFor(() => {
      expect(repo.requestPasswordReset).toHaveBeenCalledWith(EMAIL);
    });
  });
});
