import type { PlanSummary } from './plan';

/**
 * Qué se puede hacer con el estado de un plan (T4.17, ADR 0044). TypeScript puro.
 *   - `first`: publicar un borrador (pasa a activo, archiva el activo anterior de ese cliente y tipo y avisa al cliente).
 *   - `changes`: publicar los cambios de un plan activo (sube la versión del plan y avisa de que se ha actualizado).
 * Una plantilla no se publica (no es de nadie) ni se archiva, y un plan archivado es histórico: no admite nada.
 */
export type PublishAction = 'first' | 'changes';

export type PlanLifecycle = {
  readonly publish: PublishAction | null;
  readonly archive: boolean;
};

const NOTHING: PlanLifecycle = { publish: null, archive: false };

export function planLifecycle(plan: Pick<PlanSummary, 'clientId' | 'status'>): PlanLifecycle {
  if (plan.clientId === null) {
    return NOTHING;
  }
  switch (plan.status) {
    case 'draft':
      return { publish: 'first', archive: false };
    case 'active':
      return { publish: 'changes', archive: true };
    case 'archived':
      return NOTHING;
  }
}
