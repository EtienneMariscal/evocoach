import { useEffect, useRef } from 'react';

import { useSessionUser } from '@/features/auth';
import { useToast } from '@/features/feedback';

/**
 * Cierra el aviso con «Reintentar» cuando se va la cuenta que lo provocó. Ese aviso no caduca solo (`ToastHost`), así que la siguiente persona
 * que entrara en el móvil lo vería, y al pulsarlo repetiría en SU cuenta lo que intentó la anterior (T9.2: retirar un permiso termina un
 * vínculo). Los avisos sin acción se dejan: solo son un texto y desaparecen solos.
 */
export function useDismissRetryOnAccountChange(): void {
  const { dismissRetry } = useToast();
  const userId = useSessionUser()?.id ?? null;
  const previousUserId = useRef(userId);

  useEffect(() => {
    if (previousUserId.current !== null && previousUserId.current !== userId) {
      dismissRetry();
    }
    previousUserId.current = userId;
  }, [userId, dismissRetry]);
}
