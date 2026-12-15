import { skipToken, useQuery } from '@tanstack/react-query';

import { useSessionUser } from '@/features/auth';

import { photosRepository } from '../data/photos-repository';
import { clientPhotoListKey } from './photos-keys';

/**
 * Las fotos de progreso de UN cliente, para su profesional (T7.5, ADR 0062). Son solo los METADATOS (día, postura, medidas):
 * la RLS de `progress_photos` solo deja leerlos con vínculo activo y con el consentimiento de fotos vigente del cliente, así que
 * sin permiso la lista llega vacía (no se distingue de «sin fotos»). Del archivo no se sabe nada hasta que se abre una foto
 * (`usePhotoAccessUrl`). Solo vive en memoria (`persist: false`): son datos de salud de un tercero en el móvil del profesional.
 * Sin sesión no hay consulta.
 */
export function useClientPhotos(clientId: string) {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: clientPhotoListKey(userId ?? '', clientId),
    queryFn: userId === undefined ? skipToken : () => photosRepository.list(clientId),
    meta: { persist: false },
  });
}
