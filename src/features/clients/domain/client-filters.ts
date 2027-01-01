import { matchesFilter, type DashboardRow } from '@/features/dashboard';
import type { ActivePlan } from '@/features/plans';

import type { ClientSummary } from './client-list';

/** Los filtros de la lista de clientes, en el orden del diseño (ADR 0106). */
export const CLIENT_FILTERS = ['all', 'checkins', 'inactive', 'diet', 'routine'] as const;
export type ClientFilter = (typeof CLIENT_FILTERS)[number];

/** Quién cumple cada filtro. Falta el que todavía no se puede saber. */
export type FilterMatches = Partial<Record<Exclude<ClientFilter, 'all'>, ReadonlySet<string>>>;

/**
 * Los avisos salen del Panel (`null` mientras no se sepan) con su misma regla: un check-in pendiente es uno sin contestar o sin revisar. La dieta
 * y la rutina, de los planes vigentes; un borrador no cuenta, porque el cliente aún no lo tiene.
 */
export function filterMatches(
  rows: readonly DashboardRow[] | null,
  plans: readonly ActivePlan[] | null,
): FilterMatches {
  const flagged = (filter: 'checkins' | 'inactive', from: readonly DashboardRow[]) =>
    new Set(from.filter((row) => matchesFilter(row, filter)).map((row) => row.clientId));
  const withPlan = (kind: ActivePlan['kind'], from: readonly ActivePlan[]) =>
    new Set(from.filter((plan) => plan.kind === kind).map((plan) => plan.clientId));
  return {
    ...(rows === null
      ? {}
      : { checkins: flagged('checkins', rows), inactive: flagged('inactive', rows) }),
    ...(plans === null
      ? {}
      : { diet: withPlan('diet', plans), routine: withPlan('routine', plans) }),
  };
}

/** Los clientes que cumplen el filtro, en el mismo orden. Con «todos», o con uno que no se puede saber, todos. */
export function applyFilter(
  clients: readonly ClientSummary[],
  filter: ClientFilter,
  matches: FilterMatches,
): readonly ClientSummary[] {
  const ids = filter === 'all' ? undefined : matches[filter];
  return ids === undefined ? clients : clients.filter((client) => ids.has(client.clientId));
}
