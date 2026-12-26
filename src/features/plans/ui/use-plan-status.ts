import { useTranslation } from '@/core/i18n';

import type { PlanSummary } from '../domain/plan';

/**
 * El estado de un plan con palabras. Una plantilla en la base es un borrador (nunca se publica), pero decirle «Borrador» al profesional da a
 * entender que le falta un paso: se enseña como «Plantilla».
 */
export function usePlanStatus() {
  const { t } = useTranslation(['plans']);
  return ({ clientId, status }: Pick<PlanSummary, 'clientId' | 'status'>): string => {
    if (status === 'draft') {
      return clientId === null ? t('plans:statuses.template') : t('plans:statuses.draft');
    }
    return status === 'active' ? t('plans:statuses.active') : t('plans:statuses.archived');
  };
}
