import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { useSessionUser } from './use-session';

/**
 * Vacía la caché de consultas (y las mutaciones pendientes del cliente de consultas) cuando se va la cuenta: al cerrar la
 * sesión, cuando caduca o la cierran desde otro sitio, o si pasa directamente de una cuenta a otra. Así lo que leyó una
 * persona (su perfil, y mañana su plan o sus registros) no queda en memoria para la siguiente que use el móvil (T2.12).
 *
 * No hace nada al ENTRAR (de «sin sesión» a una cuenta: la caché ya se vació al salir) ni al renovarse el token (el id no
 * cambia). Se monta una vez, dentro del `QueryClientProvider` y debajo de `SessionGate`, antes de cualquier hook que lea
 * consultas de la cuenta: su efecto corre antes que el de ellos y no borra lo que la cuenta nueva empieza a pedir.
 *
 * Solo cubre la memoria. La caché persistida en disco la borra `usePersistedQueryCache` (T6.7, `features/sync`) al irse la cuenta, y la
 * base local de la cola (T6.2) no se vacía aquí: la borra `useGuardedSignOut` al cerrar sesión descartando lo pendiente y el barrido de
 * arranque quita lo que quede huérfano (T6.10); una cola con registros sin enviar se conserva a propósito.
 */
export function useClearQueriesOnAccountChange(): void {
  const queryClient = useQueryClient();
  const userId = useSessionUser()?.id ?? null;
  const previousUserId = useRef(userId);

  useEffect(() => {
    if (previousUserId.current !== null && previousUserId.current !== userId) {
      queryClient.clear();
    }
    previousUserId.current = userId;
  }, [userId, queryClient]);
}
