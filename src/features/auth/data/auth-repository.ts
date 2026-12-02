import { getSupabase } from '@/core/supabase';

import { classifyAuthError, type AuthErrorLike, type AuthResult } from '../domain/auth-error';
import { normalizeEmail } from '../domain/credentials';

const SUCCESS: AuthResult = { ok: true };

function failure(error: AuthErrorLike): AuthResult {
  return { ok: false, error: classifyAuthError(error) };
}

/** Ejecuta una llamada de Supabase Auth y la reduce a «bien» o un código de error; nunca lanza ni repite el mensaje del servidor. */
async function run(call: () => Promise<{ error: AuthErrorLike | null }>): Promise<AuthResult> {
  try {
    const { error } = await call();
    return error === null ? SUCCESS : failure(error);
  } catch {
    return { ok: false, error: 'unknown' };
  }
}

/**
 * Acceso con correo y contraseña. La verificación y la recuperación van por CÓDIGO de 6 dígitos enviado por correo, no por
 * enlace (ADR 0015): una app nativa no tiene a dónde redirigir, y así tampoco hace falta PKCE. Con el código verificado
 * Supabase abre la sesión y `useSessionStore` se entera por `onAuthStateChange`; aquí no se toca ninguna sesión.
 */
export const authRepository = {
  /**
   * Crea la cuenta y manda el código. Con un correo ya registrado y verificado el servidor responde `user_already_exists`
   * (se comprobó en local): el alta sí revela qué correos existen. Con uno registrado pero sin verificar responde como si fuera
   * nuevo, así que «bien» no significa que la cuenta sea nueva.
   */
  signUp: (email: string, password: string): Promise<AuthResult> =>
    run(() => getSupabase().auth.signUp({ email: normalizeEmail(email), password })),

  verifySignupCode: (email: string, code: string): Promise<AuthResult> =>
    run(() =>
      getSupabase().auth.verifyOtp({ email: normalizeEmail(email), token: code, type: 'signup' }),
    ),

  resendSignupCode: (email: string): Promise<AuthResult> =>
    run(() => getSupabase().auth.resend({ email: normalizeEmail(email), type: 'signup' })),

  signIn: (email: string, password: string): Promise<AuthResult> =>
    run(() => getSupabase().auth.signInWithPassword({ email: normalizeEmail(email), password })),

  /** Manda el código de recuperación. Responde igual exista o no el correo (se comprobó en local). */
  requestPasswordReset: (email: string): Promise<AuthResult> =>
    run(() => getSupabase().auth.resetPasswordForEmail(normalizeEmail(email))),

  /** Verifica el código de recuperación: abre una sesión (evento `PASSWORD_RECOVERY`) para poder cambiar la contraseña. */
  verifyRecoveryCode: (email: string, code: string): Promise<AuthResult> =>
    run(() =>
      getSupabase().auth.verifyOtp({ email: normalizeEmail(email), token: code, type: 'recovery' }),
    ),

  /** Cambia la contraseña de la sesión abierta. */
  updatePassword: (password: string): Promise<AuthResult> =>
    run(() => getSupabase().auth.updateUser({ password })),

  signOut: (): Promise<AuthResult> => run(() => getSupabase().auth.signOut()),
};
