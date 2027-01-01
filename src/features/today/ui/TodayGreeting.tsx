import { useTranslation } from '@/core/i18n';
import { formatLocalWeekdayAndMonth } from '@/core/utils/format-date';
import { useOnboardingState } from '@/features/onboarding';
import { Box, Text } from '@/ui/primitives';

import { firstName } from '../domain/greeting';

/**
 * El día y «Hola, Lucía» (ADR 0107). El nombre viene en el estado del alta, que la navegación ya ha leído para abrir esta zona: no hay otra
 * consulta y también sale sin red. Sin nombre (una caché de antes) saluda sin él.
 */
export function TodayGreeting({ today }: { today: string }) {
  const { t } = useTranslation(['today']);
  const name = firstName(useOnboardingState().state?.fullName);
  return (
    <Box gap={1} testID="today-greeting">
      <Text variant="label" tone="secondary">
        {formatLocalWeekdayAndMonth(today)}
      </Text>
      <Text variant="title">
        {name === null ? t('today:greeting.plain') : t('today:greeting.named', { name })}
      </Text>
    </Box>
  );
}
