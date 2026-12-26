import { useTranslation } from '@/core/i18n';

type NamedDay = { readonly id: string; readonly name: string | null };

/**
 * El nombre con el que se enseña un día del plan: el suyo o «Día N», que cuenta por el lugar en la lista y no por `position` (al borrar un
 * día quedan huecos en las posiciones).
 */
export function useDayTitle() {
  const { t } = useTranslation(['plans']);
  return (days: readonly NamedDay[], dayId: string): string => {
    const index = days.findIndex((day) => day.id === dayId);
    return days[index]?.name ?? t('plans:builder.days.defaultName', { number: index + 1 });
  };
}
