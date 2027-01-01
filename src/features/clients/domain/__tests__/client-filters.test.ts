import type { DashboardRow } from '@/features/dashboard';

import { applyFilter, filterMatches } from '../client-filters';
import type { ClientSummary } from '../client-list';

const client = (id: string): ClientSummary => ({
  linkId: `l-${id}`,
  clientId: id,
  fullName: id,
  startedAt: '2026-12-01T10:00:00Z',
});
const row = (clientId: string, ...flags: DashboardRow['flags'][number][]): DashboardRow => ({
  clientId,
  fullName: clientId,
  linkStartedAt: '2026-12-01T10:00:00Z',
  lastActivityAt: null,
  daysInactive: 0,
  adherence7d: null,
  adherenceComputedAt: null,
  lastCheckinAt: null,
  checkinsToReview: 0,
  checkinsOverdue: 0,
  flags,
});
const CLIENTS = ['a', 'b', 'c', 'd'].map(client);
const ids = (clients: readonly ClientSummary[]) => clients.map(({ clientId }) => clientId);

describe('filtros de clientes', () => {
  const matches = filterMatches(
    [
      row('d', 'inactive', 'checkin_overdue'),
      row('b', 'checkin_to_review'),
      row('a', 'low_adherence'),
      row('c'),
    ],
    [
      { clientId: 'c', kind: 'diet' },
      { clientId: 'a', kind: 'diet' },
      { clientId: 'a', kind: 'routine' },
      { clientId: 'otro', kind: 'routine' },
    ],
  );

  it.each([
    ['all', ['a', 'b', 'c', 'd']],
    ['checkins', ['b', 'd']],
    ['inactive', ['d']],
    ['diet', ['a', 'c']],
    ['routine', ['a']],
  ] as const)('%s, en el orden de la lista', (filter, expected) => {
    expect(ids(applyFilter(CLIENTS, filter, matches))).toEqual(expected);
  });

  it('sin saber cómo van, o qué planes tienen, faltan solo esos filtros', () => {
    expect(Object.keys(filterMatches(null, []))).toEqual(['diet', 'routine']);
    expect(Object.keys(filterMatches([], null))).toEqual(['checkins', 'inactive']);
    expect(filterMatches(null, null)).toEqual({});
  });

  it('un filtro que no se puede saber no esconde a nadie; uno que nadie cumple, a todos', () => {
    expect(applyFilter(CLIENTS, 'diet', {})).toBe(CLIENTS);
    expect(applyFilter(CLIENTS, 'diet', filterMatches(null, []))).toEqual([]);
  });
});
