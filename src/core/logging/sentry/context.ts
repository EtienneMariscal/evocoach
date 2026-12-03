import { setTag } from '@sentry/react-native';

import type { LogContext } from '../context';

/**
 * Pasa el contexto de los registros a Sentry como etiquetas (hoy solo `role`: `professional` o `client`). Sin rol (antes de
 * entrar o tras cerrar sesión) quita la etiqueta en vez de dejar la del rol anterior. Nunca se asocia la persona (`setUser`).
 */
export function applySentryContext(context: LogContext): void {
  setTag('role', context.role ?? undefined);
}
