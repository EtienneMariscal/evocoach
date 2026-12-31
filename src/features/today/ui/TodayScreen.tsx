import type { UseQueryResult } from '@tanstack/react-query';
import { Fragment, type ReactNode } from 'react';

import { useTranslation } from '@/core/i18n';
import { formatLongDate } from '@/core/utils/format-date';
import { localDateToDate } from '@/core/utils/local-date';
import { QueryStatus, useRefreshErrorToast } from '@/features/feedback';
import { MyProfessionalCard } from '@/features/links';
import { TodayWorkout } from '@/features/workouts';
import { Card, Icon, Screen, Text } from '@/ui/primitives';

import { todayView, type TodayPlan } from '../domain/today-plan';
import { useLocalToday } from '../hooks/use-local-today';
import { useRefreshTodayOnFocus, useTodayPlan } from '../hooks/use-today-plan';
import { DaySummaryCard } from './DaySummaryCard';
import { TodayMeals } from './TodayMeals';

type PlanQuery = UseQueryResult<TodayPlan | null>;

/** La dieta de hoy, o por qué no hay: cargando, error con «Reintentar», sin dieta, sin comidas, aún sin empezar o día libre. */
function TodayPlanSection({ query, today }: { query: PlanQuery; today: string }) {
  const { t } = useTranslation(['today']);

  if (query.data === undefined) {
    return (
      <QueryStatus
        query={query}
        loadingMessage={t('today:loading')}
        retryLabel={t('today:retry')}
      />
    );
  }

  const view = todayView(query.data, today);
  switch (view.kind) {
    case 'none':
      return (
        <Card>
          <Icon name="calendar" size="lg" />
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
      return null;
  }
}

/**
 * «Hoy» del cliente (T5.1, ADR 0045): con quién trabaja (o cómo vincularse, T3.3) y, debajo, las comidas del día de su dieta
 * VIGENTE con los macros de cada comida y del día, y una casilla para marcar cada una como hecha (T5.2, ADR 0048). Solo ve lo
 * que su profesional publicó: un borrador no llega a la pantalla (la RLS no se lo deja leer) y la consulta pide solo el plan
 * activo, no el histórico. Cada vez que la pestaña recupera el foco se vuelve a leer la dieta y lo marcado. Debajo va el entreno
 * de hoy (`TodayWorkout` de `features/workouts`, T5.3, ADR 0049).
 *
 * Con comidas que hacer hoy, arriba va el resumen (ADR 0105): lo que lleva del día y `summary`, las tarjetas de otras features que une la
 * ruta (semana y peso); la de su profesional baja al final, porque ya lo conoce. Sin ellas, lo primero es con quién trabaja, o
 * cómo vincularse.
 */
export function TodayScreen({ summary }: { summary: ReactNode }) {
  const plan = useTodayPlan();
  useRefreshErrorToast(plan);
  const today = useLocalToday();
  useRefreshTodayOnFocus();
  const view = plan.data === undefined ? null : todayView(plan.data, today);
  const professional = <MyProfessionalCard key="professional" />;
  const workout = <TodayWorkout key="workout" today={today} />;
  const cards = <Fragment key="summary">{summary}</Fragment>;
  // Con clave: al llegar la dieta cambian de orden sin volver a montarse, que lo releería todo.
  return (
    <Screen density="client">
      {view?.kind === 'day'
        ? [
            <DaySummaryCard key="day" day={view.day} today={today} />,
            cards,
            <TodayMeals
              key="meals"
              plan={view.plan}
              day={view.day}
              number={view.number}
              today={today}
            />,
            workout,
            professional,
          ]
        : [
            professional,
            <TodayPlanSection key="status" query={plan} today={today} />,
            workout,
            cards,
          ]}
    </Screen>
  );
}
