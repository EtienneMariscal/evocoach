/**
 * Los planes del profesional (T4.7). TypeScript puro. Una dieta o una rutina es una plantilla (sin cliente) o un plan de un
 * cliente. El estado solo avanza: borrador (solo lo ve el profesional), activo (el vigente del cliente) y archivado (histórico).
 */
export const PLAN_KINDS = ['diet', 'routine'] as const;
export type PlanKind = (typeof PLAN_KINDS)[number];

export const PLAN_STATUSES = ['draft', 'active', 'archived'] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

export type PlanSummary = {
  readonly id: string;
  readonly kind: PlanKind;
  readonly name: string;
  readonly status: PlanStatus;
  /** Nulo = plantilla. */
  readonly clientId: string | null;
  /** Instante ISO-8601 en UTC. */
  readonly updatedAt: string;
};

/** De quién es un plan vigente y de qué tipo: un cliente tiene como mucho uno de cada (índice único de la base). */
export type ActivePlan = { readonly clientId: string; readonly kind: PlanKind };

/** El máximo de filas que devuelve la API. Alcanza para los 500 clientes que se listan, con una dieta y una rutina cada uno. */
export const ACTIVE_PLAN_LIMIT = 1000;

/** Los que se piden: de sobra para la beta (un profesional no tendrá cientos de planes por cliente ni de plantillas). */
export const PLAN_LIST_LIMIT = 200;

const STATUS_ORDER: Record<PlanStatus, number> = { active: 0, draft: 1, archived: 2 };

/** El vigente primero, luego los borradores y al final los archivados; dentro de cada grupo, el más reciente primero. */
export function sortPlans(plans: readonly PlanSummary[]): readonly PlanSummary[] {
  return [...plans].sort((a, b) => {
    const byStatus = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    return byStatus !== 0 ? byStatus : b.updatedAt.localeCompare(a.updatedAt);
  });
}
