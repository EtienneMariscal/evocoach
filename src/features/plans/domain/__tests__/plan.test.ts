import { sortPlans, type PlanSummary } from '../plan';

function plan(id: string, status: PlanSummary['status'], updatedAt: string): PlanSummary {
  return { id, kind: 'diet', name: id, status, clientId: null, updatedAt };
}

describe('sortPlans', () => {
  it('pone el activo primero, luego los borradores y al final los archivados', () => {
    const sorted = sortPlans([
      plan('archivado', 'archived', '2026-12-04T10:00:00Z'),
      plan('borrador', 'draft', '2026-12-02T10:00:00Z'),
      plan('activo', 'active', '2026-12-01T10:00:00Z'),
    ]);

    expect(sorted.map((p) => p.id)).toEqual(['activo', 'borrador', 'archivado']);
  });

  it('dentro de cada estado, el más reciente primero', () => {
    const sorted = sortPlans([
      plan('viejo', 'draft', '2026-11-01T10:00:00Z'),
      plan('nuevo', 'draft', '2026-12-03T10:00:00Z'),
      plan('medio', 'draft', '2026-11-20T10:00:00Z'),
    ]);

    expect(sorted.map((p) => p.id)).toEqual(['nuevo', 'medio', 'viejo']);
  });

  it('no modifica la lista de entrada', () => {
    const input = [
      plan('a', 'archived', '2026-12-01T10:00:00Z'),
      plan('b', 'active', '2026-12-01T10:00:00Z'),
    ];

    sortPlans(input);

    expect(input.map((p) => p.id)).toEqual(['a', 'b']);
  });
});
