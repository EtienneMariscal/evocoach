import { skipToken, useQuery } from '@tanstack/react-query';

import { useSessionUser } from '@/features/auth';

import { photosRepository } from '../data/photos-repository';
import { photoListKey } from './photos-keys';

/**
 * Las fotos de progreso de la cuenta (T7.4), de la más reciente a la más antigua. Solo vive en memoria (`persist: false`): las
 * fotos son solo online (plan §3.5) y una lista de disco sin sus archivos enseñaría huecos. Sin sesión no hay consulta.
 */
export function usePhotos() {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: photoListKey(userId ?? ''),
    queryFn: userId === undefined ? skipToken : () => photosRepository.list(userId),
    meta: { persist: false },
  });
}
