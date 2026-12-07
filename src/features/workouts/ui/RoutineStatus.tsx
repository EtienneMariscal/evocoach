import type { UseQueryResult } from '@tanstack/react-query';
import { ActivityIndicator } from 'react-native';

import { mapSupabaseError, type AppErrorCode } from '@/core/errors';
import { useTranslation } from '@/core/i18n';
import { isWaitingForNetwork } from '@/core/query';
import { Box, Button, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';

import type { WorkoutPlan } from '../domain/routine';

type Props = {
  /** La consulta de la rutina, que aún NO tiene datos (el llamador ya miró `data === undefined`). */
  query: UseQueryResult<WorkoutPlan | null>;
};

/**
 * Mientras no hay datos de la rutina: el fallo con su texto y «Reintentar» (también sin red: la consulta en pausa se reanuda
 * sola al volver la conexión, ADR 0023) o «cargando». Nunca un «sin rutina» antes de saberlo.
 */
export function RoutineStatus({ query }: Props) {
  const { t } = useTranslation(['workouts', 'errors']);
  const theme = useTheme();
  const failure: AppErrorCode | null = query.isError
    ? mapSupabaseError(query.error).code
    : isWaitingForNetwork(query)
      ? 'network'
      : null;
  if (failure !== null) {
    return (
      <Box gap={3}>
        <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {t(`errors:${failure}`)}
        </Text>
        <Button
          variant="secondary"
          label={t('workouts:retry')}
          onPress={() => {
            void query.refetch();
          }}
        />
      </Box>
    );
  }
  return (
    <Box row align="center" gap={3}>
      <ActivityIndicator color={theme.color.brand.primary} />
      <Text tone="secondary" accessibilityLiveRegion="polite">
        {t('workouts:loading')}
      </Text>
    </Box>
  );
}
