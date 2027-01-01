import { clientPlanActions } from '../client-plan-actions';
import type { PlanSummary } from '../plan';

const plan = (id: string, overrides: Partial<PlanSummary> = {}): PlanSummary => ({
  id,
  kind: 'diet',
  name: id,
  status: 'active',
  clientId: 'cli-1',
  updatedAt: '2026-12-03T10:00:00Z',
  ...overrides,
});
const actionsOf = (...plans: PlanSummary[]) =>
  clientPlanActions(plans).map((action) =>
    action.kind === 'create' ? 'create' : `${action.kind} ${action.plan.id}`,
  );

describe('clientPlanActions', () => {
  it('con planes vigentes ofrece editarlos, la dieta primero, y no los borradores', () => {
    const routine = plan('r', { kind: 'routine' });
    expect(actionsOf(routine, plan('d'), plan('b', { status: 'draft' }))).toEqual([
      'edit d',
      'edit r',
    ]);
    expect(actionsOf(routine)).toEqual(['edit r']);
  });

  it('sin vigentes sigue con el borrador más reciente', () => {
    expect(
      actionsOf(
        plan('viejo', { status: 'draft', updatedAt: '2026-12-01T10:00:00Z' }),
        plan('nuevo', { status: 'draft', kind: 'routine' }),
        plan('a', { status: 'archived', updatedAt: '2026-12-09T10:00:00Z' }),
      ),
    ).toEqual(['draft nuevo']);
  });

  it('sin nada que editar (un archivado no se edita) ofrece crear', () => {
    expect(actionsOf()).toEqual(['create']);
    expect(actionsOf(plan('a', { status: 'archived' }))).toEqual(['create']);
  });
});
