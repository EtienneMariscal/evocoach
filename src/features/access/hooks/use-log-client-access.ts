import { useMutation } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { retryDelay, shouldRetry } from '@/core/errors';
import { logger } from '@/core/logging';
import { getSessionUser, useSessionUser } from '@/features/auth';

import { accessRepository } from '../data/access-repository';
import type { ClientAccess } from '../domain/access';

/**
 * Anota que el profesional tiene abierto algo de un cliente (T9.7, ADR 0092), cada vez que la pantalla recupera el foco: el servidor descarta lo repetido.
 * `null` mientras no haya nada que ver.
 *
 * No estorba: si falla se reintenta como una lectura, sin red espera a que vuelva (lo abierto puede venir de la caché) y nunca avisa al profesional. Si se ha
 * cerrado la sesión mientras esperaba no se manda: lo firmaría otra persona.
 */
export function useLogClientAccess(access: ClientAccess | null): void {
  const owner = useSessionUser()?.id;
  const { mutate } = useMutation({
    networkMode: 'online',
    retry: shouldRetry,
    retryDelay,
    mutationFn: async (entry: ClientAccess & { owner: string }) => {
      if (getSessionUser()?.id === entry.owner) {
        await accessRepository.log(entry);
      }
    },
    onError: (error) => {
      logger.warn('access.log_failed', error);
    },
  });
  const action = access?.action;
  const clientId = access?.clientId;
  const checkinId = access?.checkinId;
  useFocusEffect(
    useCallback(() => {
      if (owner !== undefined && action !== undefined && clientId !== undefined) {
        mutate({ owner, action, clientId, ...(checkinId === undefined ? {} : { checkinId }) });
      }
    }, [mutate, owner, action, clientId, checkinId]),
  );
}
