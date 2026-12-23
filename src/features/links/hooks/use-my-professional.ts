import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { userQueryKeys } from '@/core/query';
import { useSessionUser } from '@/features/auth';

import { linksRepository } from '../data/links-repository';
import type { MyProfessional } from '../domain/link';

const linksKeys = userQueryKeys('links');

/** La clave del profesional de un cliente (por cuenta: no se mezcla con la de otra, ADR 0023). */
export const myProfessionalKey = (userId: string) => linksKeys.scoped(userId, 'my-professional');

/** El profesional con vínculo activo del cliente con sesión, o `null` si no tiene. */
export function useMyProfessional() {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: myProfessionalKey(userId ?? ''),
    queryFn: userId === undefined ? skipToken : () => linksRepository.myProfessional(),
  });
}

/**
 * Vuelve a leer lo del vínculo. Devolver la promesa mantiene la mutación «en curso» hasta que está al día: el botón sigue
 * ocupado hasta entonces.
 */
export function useRefreshLinks() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  return () =>
    userId === undefined
      ? Promise.resolve()
      : queryClient.invalidateQueries({ queryKey: linksKeys.user(userId) });
}

/**
 * El vínculo del cliente ha terminado por otra vía que `end_link` (retirar el permiso de los datos de salud, T9.2) y el servidor ya lo ha
 * confirmado: «Tu profesional» deja de enseñarlo sin esperar a otra lectura. Recibe la cuenta que hizo el cambio.
 */
export function useForgetMyProfessional() {
  const queryClient = useQueryClient();
  return (userId: string) => {
    queryClient.setQueryData<MyProfessional | null>(myProfessionalKey(userId), null);
  };
}

/**
 * Canjea un código (ya normalizado) y crea el vínculo. Se vuelve a leer el vínculo también si falla (puede que el canje
 * ocurriera en otro dispositivo). Los fallos son `AppError`: los muestra quien llama.
 */
export function useRedeemInvitation() {
  const refresh = useRefreshLinks();
  return useMutation({
    mutationFn: (code: string) => linksRepository.redeem(code),
    onSettled: refresh,
  });
}
