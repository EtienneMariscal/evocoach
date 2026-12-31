import { PLAN_KINDS, sortPlans, type PlanKind, type PlanSummary } from './plan';

/** Lo que ofrece la barra de abajo de la ficha de un cliente. */
export type ClientPlanAction =
  | { readonly kind: 'edit'; readonly planKind: PlanKind; readonly plan: PlanSummary }
  | { readonly kind: 'draft'; readonly plan: PlanSummary }
  | { readonly kind: 'create' };

/**
 * Qué puede hacer el profesional con los planes de un cliente sin salir de la ficha (ADR 0108). TypeScript puro. Abrir los vigentes (la dieta, la rutina o los dos); si no
 * tiene ninguno, seguir con su borrador más reciente; y si tampoco, crear uno.
 */
export function clientPlanActions(plans: readonly PlanSummary[]): readonly ClientPlanAction[] {
  const sorted = sortPlans(plans);
  const active = PLAN_KINDS.flatMap((planKind) => {
    const plan = sorted.find((item) => item.kind === planKind && item.status === 'active');
    return plan === undefined ? [] : [{ kind: 'edit' as const, planKind, plan }];
  });
  if (active.length > 0) {
    return active;
  }
  const draft = sorted.find((item) => item.status === 'draft');
  return [draft === undefined ? { kind: 'create' } : { kind: 'draft', plan: draft }];
}
