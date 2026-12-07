import type { UseQueryResult } from '@tanstack/react-query';
import { ActivityIndicator } from 'react-native';

import { mapSupabaseError, type AppErrorCode } from '@/core/errors';
import { useTranslation } from '@/core/i18n';
import { isWaitingForNetwork } from '@/core/query';
import { formatLongDate } from '@/core/utils/format-date';
import { localDateToDate } from '@/core/utils/local-date';
import { MyProfessionalCard } from '@/features/links';
import { TodayWorkout } from '@/features/workouts';
import { Box, Button, Card, Screen, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';

import { todayView, type TodayPlan } from '../domain/today-plan';
import { useLocalToday } from '../hooks/use-local-today';
import { useRefreshTodayOnFocus, useTodayPlan } from '../hooks/use-today-plan';
import { TodayMeals } from './TodayMeals';

type PlanQuery = UseQueryResult<TodayPlan | null>;

/** La dieta de hoy, o por qué no hay: cargando, error con «Reintentar», sin dieta, sin comidas, aún sin empezar o día libre. */
function TodayPlanSection({ query, today }: { query: PlanQuery; today: string }) {
  const { t } = useTranslation(['today', 'errors']);
  const theme = useTheme();

  if (query.data === undefined) {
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
            label={t('today:retry')}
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
          {t('today:loading')}
        </Text>
      </Box>
    );
  }

  const view = todayView(query.data, today);
  switch (view.kind) {
    case 'none':
      return (
        <Card>
          <Text variant="heading">{t('today:none.title')}</Text>
          <Text tone="secondary">{t('today:none.description')}</Text>
        </Card>
      );
    case 'empty':
      return <Text tone="secondary">{t('today:empty')}</Text>;
    case 'not-started': {
      const startsOn = localDateToDate(view.startsOn);
      return (
        <Text tone="secondary">
          {t('today:notStarted', {
            name: view.plan.name,
            date: startsOn === null ? view.startsOn : formatLongDate(startsOn),
          })}
        </Text>
      );
    }
    case 'rest':
      return <Text tone="secondary">{t('today:rest', { name: view.plan.name })}</Text>;
    case 'day':
      return <TodayMeals plan={view.plan} day={view.day} number={view.number} />;
  }
}

/**
 * «Hoy» del cliente (T5.1, ADR 0045): con quién trabaja (o cómo vincularse, T3.3) y, debajo, las comidas del día de su dieta
 * VIGENTE con los macros de cada comida y del día. Solo ve lo que su profesional publicó: un borrador no llega a la pantalla (la
 * RLS no se lo deja leer) y la consulta pide solo el plan activo, no el histórico. Cada vez que la pestaña recupera el foco se
 * vuelve a leer. Debajo va el entreno de hoy (`TodayWorkout` de `features/workouts`, T5.3, ADR 0049). El registro de lo comido
 * (T5.2) se añade más adelante.
 */
export function TodayScreen() {
  const plan = useTodayPlan();
  const today = useLocalToday();
  useRefreshTodayOnFocus();
  return (
    <Screen density="client">
      <MyProfessionalCard />
      <TodayPlanSection query={plan} today={today} />
      <TodayWorkout today={today} />
    </Screen>
  );
}
