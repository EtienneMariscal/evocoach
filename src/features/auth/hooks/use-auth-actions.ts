import { useCallback, useEffect, useState } from 'react';

import { authRepository } from '../data/auth-repository';
import type { AuthResult } from '../domain/auth-result';
import type { LoginValues, RegisterValues, ResetPasswordValues } from '../domain/credentials';
import { useAuthAction } from './use-auth-action';
import { useRecoveryStore } from './recovery-store';

const signUp = (values: RegisterValues) => authRepository.signUp(values.email, values.password);
const requestPasswordReset = (email: string) => authRepository.requestPasswordReset(email);
const signOut = () => authRepository.signOut();

/** Crea la cuenta y manda el código de verificación. */
export function useSignUp() {
  return useAuthAction(signUp);
}

/**
 * Acceso con correo y contraseña. Si el correo aún no está verificado, el servidor no manda otro código por sí solo: se
 * pide aquí (sin importar si falla, p. ej. por haberse enviado hace poco) y la pantalla lleva a verificarlo.
 */
export function useSignIn() {
  const signIn = useCallback(async (values: LoginValues): Promise<AuthResult> => {
    const result = await authRepository.signIn(values.email, values.password);
    if (!result.ok && result.error === 'email_not_confirmed') {
      await authRepository.resendSignupCode(values.email);
    }
    return result;
  }, []);
  return useAuthAction(signIn);
}

/** Verifica el código del alta; al conseguirlo Supabase abre la sesión. */
export function useVerifySignupCode(email: string) {
  const verify = useCallback(
    (code: string) => authRepository.verifySignupCode(email, code),
    [email],
  );
  return useAuthAction(verify);
}

export function useResendSignupCode(email: string) {
  const resend = useCallback(() => authRepository.resendSignupCode(email), [email]);
  return useAuthAction(resend);
}

/** Pide el código de recuperación de la contraseña. */
export function useRequestPasswordReset() {
  return useAuthAction(requestPasswordReset);
}

/**
 * Cambia la contraseña con el código de recuperación: verifica el código (eso abre una sesión) y fija la contraseña nueva.
 * Mientras tanto la marca de recuperación mantiene a la persona en las pantallas de acceso (`useAppAccess`). Si el código ya valió y
 * la contraseña se rechaza, se puede reintentar solo con otra contraseña (`verified`): el código no se puede usar dos veces.
 */
export function useResetPassword(email: string) {
  const [verified, setVerified] = useState(false);

  const reset = useCallback(
    async (values: ResetPasswordValues): Promise<AuthResult> => {
      const { begin, end } = useRecoveryStore.getState();
      begin();
      if (!verified) {
        const check = await authRepository.verifyRecoveryCode(email, values.code);
        if (!check.ok) {
          end();
          return check;
        }
        setVerified(true);
      }
      const update = await authRepository.updatePassword(values.password);
      if (update.ok) {
        end();
      }
      return update;
    },
    [email, verified],
  );

  const action = useAuthAction(reset);

  // Salir de la pantalla (también tras verificar el código, con la sesión ya abierta) no deja la marca puesta.
  useEffect(
    () => () => {
      useRecoveryStore.getState().end();
    },
    [],
  );

  return { ...action, verified };
}

/** Cierra la sesión (provisional hasta los ajustes de T2.12). */
export function useSignOut() {
  return useAuthAction(signOut);
}
