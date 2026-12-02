import { Redirect, usePathname } from 'expo-router';
import type { ReactNode } from 'react';

import { useSessionStatus } from '../hooks/use-session';
import { useRecoveryStore } from '../hooks/recovery-store';

/** La ruta donde se elige la contraseña nueva: es la única de acceso que puede verse ya con la sesión abierta. */
export const RESET_PASSWORD_PATH = '/reset-password';

/**
 * Guarda de las pantallas de acceso: quien ya tiene sesión no las ve, va a la pantalla de inicio. La excepción es cambiar la
 * contraseña con el código de recuperación, que abre la sesión ANTES de elegirla. Provisional: T2.8 pone la navegación por rol.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const status = useSessionStatus();
  const recovering = useRecoveryStore((state) => state.pending);
  const pathname = usePathname();

  if (status === 'signed-in' && !(recovering && pathname === RESET_PASSWORD_PATH)) {
    return <Redirect href="/" />;
  }
  return <>{children}</>;
}
