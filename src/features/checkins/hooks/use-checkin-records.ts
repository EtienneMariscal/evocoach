import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { useSessionUser } from '@/features/auth';

import { checkinRecordsRepository } from '../data/checkin-records-repository';
import {
  checkinInboxKey,
  checkinRecordKey,
  clientCheckinsKey,
  useTemplateMutation,
} from './use-checkins';

/** La bandeja del profesional (T7.10, ADR 0067): los check-ins enviados que aún no ha revisado. Sin sesión no hay consulta. */
export function useCheckinInbox() {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: checkinInboxKey(userId ?? ''),
    queryFn: userId === undefined ? skipToken : () => checkinRecordsRepository.inbox(),
  });
}

/** Los check-ins enviados y revisados de un cliente, para su profesional (la pestaña «Check-ins» de la ficha). */
export function useClientCheckins(clientId: string) {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: clientCheckinsKey(userId ?? '', clientId),
    queryFn: userId === undefined ? skipToken : () => checkinRecordsRepository.forClient(clientId),
  });
}

/** El historial de check-ins del propio cliente, con el comentario de su profesional. */
export function useMyCheckins() {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: clientCheckinsKey(userId ?? '', userId ?? ''),
    queryFn: userId === undefined ? skipToken : () => checkinRecordsRepository.forClient(userId),
  });
}

/**
 * Vuelve a leer el historial del cliente cada vez que la pestaña recupera el foco: las pestañas siguen montadas al cambiar de una a
 * otra, y sin esto el cliente no vería el comentario que su profesional acaba de dejar hasta reiniciar la app. No reinicia una
 * lectura que ya está en curso.
 */
export function useRefreshMyCheckinsOnFocus() {
  useRefreshClientCheckinsOnFocus(useSessionUser()?.id);
}

/** Lo mismo con los de un cliente, para la ficha que ve su profesional (ADR 0108). */
export function useRefreshClientCheckinsOnFocus(clientId: string | undefined) {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  useFocusEffect(
    useCallback(() => {
      if (userId !== undefined && clientId !== undefined) {
        void queryClient.invalidateQueries(
          { queryKey: clientCheckinsKey(userId, clientId) },
          { cancelRefetch: false },
        );
      }
    }, [userId, clientId, queryClient]),
  );
}

/** Un check-in enviado con sus respuestas, o `null` si ya no se ve (vínculo terminado, ajeno, aún pendiente). */
export function useCheckinRecord(checkinId: string) {
  const userId = useSessionUser()?.id;
  return useQuery({
    queryKey: checkinRecordKey(userId ?? '', checkinId),
    queryFn: userId === undefined ? skipToken : () => checkinRecordsRepository.read(checkinId),
  });
}

/**
 * Revisa un check-in enviado (`null` = sin comentario). Como el resto de escrituras de cuestionarios, no termina hasta releer todo lo
 * de check-ins de la cuenta: así la bandeja y la ficha ya no lo ofrecen como pendiente de revisar.
 */
export function useReviewCheckin(checkinId: string) {
  return useTemplateMutation<string | null>((feedback) =>
    checkinRecordsRepository.review(checkinId, feedback),
  );
}
