import { useMemo, useState } from 'react';

import type { DashboardRow } from '@/features/dashboard';
import { useActivePlans } from '@/features/plans';

import {
  CLIENT_FILTERS,
  applyFilter,
  filterMatches,
  type ClientFilter,
} from '../domain/client-filters';
import type { ClientList } from './use-client-list';

/**
 * El filtro de la lista de clientes (ADR 0106), que se suma a la búsqueda. Solo se ofrecen los que se pueden saber: si falla la lectura del Panel o la
 * de los planes, faltan los suyos y la lista sigue entera. Los avisos dicen cuántos clientes hay, sin contar la búsqueda.
 */
export function useClientFilter(list: ClientList, rows: readonly DashboardRow[] | null) {
  const plans = useActivePlans();
  const [wanted, select] = useState<ClientFilter>('all');
  const matches = useMemo(() => filterMatches(rows, plans.data ?? null), [rows, plans.data]);
  const selected = wanted === 'all' || matches[wanted] !== undefined ? wanted : 'all';
  const visible = useMemo(
    () => applyFilter(list.visible, selected, matches),
    [list.visible, selected, matches],
  );
  const all = list.sorted ?? [];
  const options = CLIENT_FILTERS.filter(
    (filter) => filter === 'all' || matches[filter] !== undefined,
  ).map((filter) => ({
    filter,
    count:
      filter === 'checkins' || filter === 'inactive'
        ? applyFilter(all, filter, matches).length
        : null,
  }));
  return { plans, options: all.length === 0 ? [] : options, selected, select, visible };
}

export type ClientFilterState = ReturnType<typeof useClientFilter>;
