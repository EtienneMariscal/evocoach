import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';

import { queryFailureCode, userQueryKeys } from '@/core/query';
import { useSessionUser } from '@/features/auth';

import { dashboardRepository } from '../data/dashboard-repository';
import {
  DASHBOARD_LIMIT,
  countByFilter,
  filterRows,
  summarize,
  type DashboardFilter,
} from '../domain/dashboard';

const dashboardKeys = userQueryKeys('dashboard');

/** La clave del panel de un profesional (por cuenta: no se mezcla con la de otra, ADR 0023). */
export const dashboardKey = (userId: string) => dashboardKeys.scoped(userId, 'rows');

/**
 * Vuelve a leer el panel cada vez que su pestaña recupera el foco. Las pestañas siguen montadas al cambiar de una a otra, así que
 * sin esto el panel enseñaría lo de la última vez que se abrió: un cliente desvinculado desde «Clientes», un check-in recién
 * revisado o actividad nueva no se verían hasta cerrar la app. Con `cancelRefetch: false`, si ya hay una lectura en curso (la
 * primera, al montar) no se pide otra.
 */
export function useRefreshDashboardOnFocus() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  useFocusEffect(
    useCallback(() => {
      if (userId !== undefined) {
        void queryClient.invalidateQueries(
          { queryKey: dashboardKey(userId) },
          { cancelRefetch: false },
        );
      }
    }, [userId, queryClient]),
  );
}

/**
 * El panel del profesional con sesión (T8.3, ADR 0071): las filas que da `get_dashboard` (ya ordenadas por riesgo), el filtro
 * elegido, los números de arriba y las filas que quedan tras el filtro. `rows` es `null` mientras no hay lista que enseñar y
 * `failure` dice por qué (con la lista ya cargada, un refresco fallido la deja y no es un fallo de la pantalla).
 */
export function useDashboard() {
  const userId = useSessionUser()?.id;
  const query = useQuery({
    queryKey: dashboardKey(userId ?? ''),
    queryFn: userId === undefined ? skipToken : () => dashboardRepository.read(),
  });
  useRefreshDashboardOnFocus();
  const [filter, setFilter] = useState<DashboardFilter>('all');

  const rows = query.data ?? null;
  const summary = useMemo(() => (rows === null ? null : summarize(rows)), [rows]);
  const counts = useMemo(() => (rows === null ? null : countByFilter(rows)), [rows]);
  const visible = useMemo(() => (rows === null ? [] : filterRows(rows, filter)), [rows, filter]);

  return {
    query,
    rows,
    summary,
    counts,
    visible,
    filter,
    setFilter,
    failure: queryFailureCode(query),
    /** La lista llegó al tope del servidor: puede haber clientes que no entran. */
    capped: rows !== null && rows.length >= DASHBOARD_LIMIT,
  };
}

export type DashboardPanel = ReturnType<typeof useDashboard>;
