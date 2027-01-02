import type { AppErrorCode } from '@/core/errors';
import { useIsRecoveringPassword, useSessionStatus } from '@/features/auth';
import { useOnboardingState } from '@/features/onboarding';
import { useRenewalDue } from '@/features/privacy';

import { resolveAccess, type AppAccess } from '../domain/access';

export type AppAccessResult = {
  readonly access: AppAccess;
  /** Por qué no se pudo leer el perfil (solo con `access === 'error'`; `null` si la causa no es un error de lectura). */
  readonly errorCode: AppErrorCode | null;
  readonly retry: () => void;
};

/** La zona de la app a la que pertenece la persona ahora mismo (ver `AppAccess`). Se vuelve a calcular al cambiar la sesión o el perfil. */
export function useAppAccess(): AppAccessResult {
  const session = useSessionStatus();
  const recoveringPassword = useIsRecoveringPassword();
  const { status, state, errorCode, retry } = useOnboardingState();
  const renewing = useRenewalDue(state);

  const access = resolveAccess({
    session,
    recoveringPassword,
    onboarding: status,
    role: state?.role ?? null,
    renewing,
    leaving: (state?.deletesAt ?? null) !== null,
  });
  return { access, errorCode, retry };
}
