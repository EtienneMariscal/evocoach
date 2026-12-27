import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { mapSupabaseError, type AppErrorCode } from '@/core/errors';
import { isWaitingForNetwork, useRetryRead } from '@/core/query';
import { useSessionUser } from '@/features/auth';

import { photosRepository } from '../data/photos-repository';
import {
  PHOTO_URL_STALE_MS,
  PHOTO_URL_TTL_SECONDS,
  isUrlUsable,
  type ProgressPhoto,
} from '../domain/photo-gallery';
import { photoUrlKey } from './photos-keys';

/** En qué punto está la URL de una foto: lista para pintar, pidiéndose o fallida (con el código de su error). */
export type PhotoUrl =
  | { readonly status: 'ready'; readonly url: string }
  | { readonly status: 'loading' }
  | { readonly status: 'failed'; readonly code: AppErrorCode; readonly retry: () => void };

/**
 * La URL firmada para VER una foto propia (T7.4, ADR 0061). Una por foto, que se pide cuando la foto aparece en pantalla (la lista
 * es virtualizada) y vale `PHOTO_URL_TTL_SECONDS`. Es una credencial al portador: la consulta no se persiste (`meta.persist:
 * false`) y se olvida de la memoria al caducar (`gcTime`). Su `staleTime` es lo que sirve la URL (`PHOTO_URL_STALE_MS`), así que al
 * abrir la foto una URL que ya no sirve se vuelve a pedir sola; mientras llega, la foto sigue «cargando» en vez de intentar una que
 * va a fallar (`isUrlUsable`, mirado a la hora de MONTAR: una URL leída después de montar es recién firmada, y una foto que ya se
 * pintó no se vuelve a cargar por que su URL envejezca).
 */
export function usePhotoUrl(photo: ProgressPhoto): PhotoUrl {
  const userId = useSessionUser()?.id;
  const retry = useRetryRead();
  const [mountedAt] = useState(() => Date.now());
  const query = useQuery({
    queryKey: photoUrlKey(userId ?? '', photo.id),
    queryFn: userId === undefined ? skipToken : () => photosRepository.signedUrl(photo.storagePath),
    staleTime: PHOTO_URL_STALE_MS,
    gcTime: PHOTO_URL_TTL_SECONDS * 1000,
    // Al volver la red solo se vuelve a pedir la que no se llegó a leer: una foto ya pintada no se descarga de nuevo porque su URL
    // haya envejecido mientras la red estaba caída.
    refetchOnReconnect: (current) => current.state.data === undefined,
    meta: { persist: false },
  });
  const { data, dataUpdatedAt, refetch } = query;
  const usable =
    data !== undefined && (dataUpdatedAt >= mountedAt || isUrlUsable(dataUpdatedAt, mountedAt));

  if (usable) {
    return { status: 'ready', url: data };
  }
  // `isWaitingForNetwork` ya exige que no haya datos: una URL vieja que espera a la red sigue «cargando».
  if (query.isError || isWaitingForNetwork(query)) {
    return {
      status: 'failed',
      code: query.isError ? mapSupabaseError(query.error).code : 'network',
      retry: () => {
        void retry(refetch);
      },
    };
  }
  return { status: 'loading' };
}

/**
 * Pide otra URL para esta foto. Hace falta cuando la que se tenía llegó bien pero no sirvió para descargar la imagen (la red se
 * cayó a medias, o caducó con la pantalla abierta): la consulta no falló, así que `retry` de `usePhotoUrl` no existe en ese caso.
 */
export function useRefreshPhotoUrl(photo: ProgressPhoto): () => void {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  return () => {
    if (userId !== undefined) {
      void queryClient.invalidateQueries({ queryKey: photoUrlKey(userId, photo.id) });
    }
  };
}
