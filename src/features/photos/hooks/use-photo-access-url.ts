import { PHOTO_ACCESS_URL_TTL_SECONDS } from '@contracts/photo-access';
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { mapSupabaseError } from '@/core/errors';
import { isWaitingForNetwork, useRetryRead } from '@/core/query';
import { useSessionUser } from '@/features/auth';

import { photoAccessRepository } from '../data/photo-access-repository';
import { photoAccessKey } from './photos-keys';
import type { PhotoUrl } from './use-photo-url';

/** En qué punto está la URL de una foto de un cliente: lista para pintar, pidiéndose o fallida (con el código de su error). */
export type PhotoAccessUrl = PhotoUrl;

/**
 * La URL firmada para VER una foto de un cliente (T7.5, ADR 0062), pedida a `photo-access` (ADR 0060). **Cada petición que llega
 * al servidor es un acceso registrado** en `access_logs`, a la vista del cliente: por eso esta consulta pide una vez por apertura
 * de la foto y nada más.
 *   - `staleTime: 0` y solo se usa una URL leída DESPUÉS de montar (`dataUpdatedAt >= mountedAt`): al volver a abrir una foto
 *     se pide otra (otro acceso) y nunca se enseña una de la apertura anterior, que puede haber caducado (60 s).
 *   - Sin reintentos automáticos (`retry: false`) ni al volver la red (`refetchOnReconnect: false`): cada intento que llega es un
 *     acceso, así que solo se repite si la persona pulsa «Reintentar».
 *   - Es una credencial al portador: la consulta no se persiste (`meta.persist: false`) y se olvida de la memoria al caducar la URL.
 * Con la URL leída, la imagen se queda pintada aunque la URL caduque: no se vuelve a pedir por que envejezca.
 */
export function usePhotoAccessUrl(photoId: string): PhotoAccessUrl {
  const userId = useSessionUser()?.id;
  const retry = useRetryRead();
  const [mountedAt] = useState(() => Date.now());
  const query = useQuery({
    queryKey: photoAccessKey(userId ?? '', photoId),
    queryFn: userId === undefined ? skipToken : () => photoAccessRepository.signedUrl(photoId),
    staleTime: 0,
    gcTime: PHOTO_ACCESS_URL_TTL_SECONDS * 1000,
    retry: false,
    refetchOnReconnect: false,
    meta: { persist: false },
  });
  const { data, dataUpdatedAt, refetch } = query;

  if (data !== undefined && dataUpdatedAt >= mountedAt) {
    return { status: 'ready', url: data };
  }
  // Lo que haya en memoria de una apertura anterior (la consulta vive 60 s) no cuenta: se mira como si no hubiera datos, y un error
  // viejo no se enseña mientras la petición de esta apertura está en marcha.
  const failed = query.isError && !query.isFetching;
  if (failed || isWaitingForNetwork({ data: undefined, fetchStatus: query.fetchStatus })) {
    return {
      status: 'failed',
      code: failed ? mapSupabaseError(query.error).code : 'network',
      retry: () => {
        void retry(refetch);
      },
    };
  }
  return { status: 'loading' };
}

/**
 * Pide otra URL para esta foto (otro acceso registrado). Hace falta cuando la que se tenía llegó bien pero no sirvió para
 * descargar la imagen (la red se cayó a medias, o caducó): la consulta no falló, así que no hay `retry` en ese caso.
 */
export function useRefreshPhotoAccessUrl(photoId: string): () => void {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  return () => {
    if (userId !== undefined) {
      void queryClient.invalidateQueries({ queryKey: photoAccessKey(userId, photoId) });
    }
  };
}
