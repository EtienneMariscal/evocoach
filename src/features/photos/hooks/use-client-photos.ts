import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { useIsFocused } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { useSessionUser } from '@/features/auth';

import { photosRepository } from '../data/photos-repository';
import { clientPhotoListKey } from './photos-keys';

/** Cada cuánto se vuelve a mirar si las fotos se pueden seguir viendo, con una de sus pantallas delante. */
export const CLIENT_PHOTOS_RECHECK_MS = 10_000;

/**
 * Las fotos de progreso de UN cliente, para su profesional (T7.5, ADR 0062). Son solo los METADATOS (día, postura, medidas):
 * la RLS de `progress_photos` solo deja leerlos con vínculo activo y con el consentimiento de fotos vigente del cliente, así que
 * sin permiso la lista llega vacía (no se distingue de «sin fotos»). Del archivo no se sabe nada hasta que se abre una foto
 * (`usePhotoAccessUrl`). Solo vive en memoria (`persist: false`): son datos de salud de un tercero en el móvil del profesional.
 * Sin sesión no hay consulta.
 *
 * El permiso puede retirarse con la lista o una foto ya abiertas (T9.3, ADR 0083). El servidor lo aplica en la siguiente lectura, así que la
 * pantalla que está delante la repite cada `CLIENT_PHOTOS_RECHECK_MS` y al volver la app a primer plano: la lista se vacía y el visor, que solo
 * existe con su foto en ella, se cierra. Leer la lista no es ver ninguna foto: no deja accesos registrados.
 */
export function useClientPhotos(clientId: string) {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  const focused = useIsFocused();

  useEffect(() => {
    if (!focused || userId === undefined) {
      return undefined;
    }
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void queryClient.invalidateQueries({ queryKey: clientPhotoListKey(userId, clientId) });
      }
    });
    return () => {
      subscription.remove();
    };
  }, [focused, userId, clientId, queryClient]);

  return useQuery({
    queryKey: clientPhotoListKey(userId ?? '', clientId),
    queryFn: userId === undefined ? skipToken : () => photosRepository.list(clientId),
    // La lista sigue montada debajo del visor: solo pregunta la pantalla que está delante. Y solo si ya la leyó: repetir una consulta sin
    // datos la devuelve a «cargando» y se llevaría el error con su «Reintentar».
    refetchInterval: ({ state }) =>
      focused && state.data !== undefined ? CLIENT_PHOTOS_RECHECK_MS : false,
    meta: { persist: false },
  });
}
