import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { AppError } from '@/core/errors';
import { useSessionUser } from '@/features/auth';

import { photoConsentRepository } from '../data/photo-consent-repository';
import { photoConsentKey } from './photos-keys';

/** Si el cliente ha dado el consentimiento de las fotos (T7.2). Sin sesión no hay consulta. */
export function usePhotoConsent() {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: photoConsentKey(userId ?? ''),
    queryFn: userId === undefined ? skipToken : () => photoConsentRepository.isGranted(userId),
  });
}

/**
 * Da el consentimiento de las fotos. `grant` lanza el `AppError` del fallo (la pantalla enseña el aviso con «Reintentar»); al
 * terminar bien, la caché ya dice «concedido» sin esperar a releer.
 */
export function useGrantPhotoConsent() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async () => {
      if (userId === undefined) {
        throw new AppError('auth');
      }
      await photoConsentRepository.grant();
      queryClient.setQueryData(photoConsentKey(userId), true);
    },
  });
  return { grant: mutation.mutateAsync, isPending: mutation.isPending };
}

/**
 * El permiso de una cuenta se ha dado o retirado desde los ajustes (T9.2): la pantalla de subir fotos lo sabe sin volver a leerlo. Recibe la
 * cuenta que hizo el cambio: la respuesta puede llegar cuando ya hay otra sesión.
 */
export function useSetPhotoConsent() {
  const queryClient = useQueryClient();
  return (userId: string, granted: boolean) => {
    queryClient.setQueryData(photoConsentKey(userId), granted);
  };
}
