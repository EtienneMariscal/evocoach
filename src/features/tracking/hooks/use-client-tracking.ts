import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { useSessionUser } from '@/features/auth';

import { bodyMeasurementsRepository } from '../data/body-measurements-repository';
import type { MeasurementType } from '../domain/measurements';
import {
  clientMeasurementHistoryKey,
  clientRecentMeasurementsKey,
  clientTrackingKey,
  clientWeightKey,
} from './tracking-keys';

/**
 * El historial de peso de un CLIENTE, leído por su profesional (T5.10, ADR 0057), del día más reciente al más antiguo. Es la misma
 * consulta que la del cliente con el id del cliente (la RLS deja leer `body_measurements` solo al profesional con vínculo activo),
 * pero con la clave del profesional. Sin sesión no hay consulta.
 */
export function useClientWeightHistory(clientId: string) {
  const proId = useSessionUser()?.id;
  return useQuery({
    queryKey: clientWeightKey(proId ?? '', clientId),
    queryFn:
      proId === undefined ? skipToken : () => bodyMeasurementsRepository.weightHistory(clientId),
  });
}

/** Las últimas medidas de un cliente, de todos los tipos, leídas por su profesional (ADR 0108). Sin sesión no hay consulta. */
export function useClientRecentMeasurements(clientId: string) {
  const proId = useSessionUser()?.id;
  return useQuery({
    queryKey: clientRecentMeasurementsKey(proId ?? '', clientId),
    queryFn:
      proId === undefined
        ? skipToken
        : () => bodyMeasurementsRepository.recentMeasurements(clientId),
  });
}

/** El historial de UN tipo de medida de un cliente, leído por su profesional (T5.10). Sin sesión no hay consulta. */
export function useClientMeasurementHistory(clientId: string, type: MeasurementType) {
  const proId = useSessionUser()?.id;
  return useQuery({
    queryKey: clientMeasurementHistoryKey(proId ?? '', clientId, type),
    queryFn:
      proId === undefined
        ? skipToken
        : () => bodyMeasurementsRepository.measurementHistory(clientId, type),
  });
}

/**
 * Vuelve a leer el seguimiento del cliente cada vez que su ficha recupera el foco: el cliente registra desde su móvil, y lo que el
 * profesional ve no cambiaría hasta cerrar la app. Relee lo que está en pantalla (peso y el tipo de medida elegido; el resto queda
 * obsoleto y se relee al abrirse). `cancelRefetch: false` no cancela una lectura en curso (la del primer montaje).
 */
export function useRefreshClientTrackingOnFocus(clientId: string) {
  const proId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  useFocusEffect(
    useCallback(() => {
      if (proId !== undefined) {
        void queryClient.invalidateQueries(
          { queryKey: clientTrackingKey(proId, clientId) },
          { cancelRefetch: false },
        );
      }
    }, [proId, clientId, queryClient]),
  );
}
