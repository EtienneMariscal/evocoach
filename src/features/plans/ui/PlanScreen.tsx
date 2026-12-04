import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { mapSupabaseError, type AppErrorCode } from '@/core/errors';
import { useTranslation } from '@/core/i18n';
import { isWaitingForNetwork } from '@/core/query';
import { Box, Button, Card, Screen, StackHeader, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';

import { isPlanEditable, type DietMeal, type PlanDay } from '../domain/plan-structure';
import { usePlanStructure } from '../hooks/use-plan-structure';
import { AddDayForm, AddMealForm, useMealTypeLabels } from './StructureForms';

/** Un mensaje de estado de la pantalla del plan (cargando, error con «Reintentar», no encontrado). */
function Status({ children }: { children: React.ReactNode }) {
  return <Screen density="pro">{children}</Screen>;
}

type DayCardProps = {
  planId: string;
  day: PlanDay;
  editable: boolean;
  adding: boolean;
  onAddMeal: () => void;
  onDone: () => void;
};

function MealRow({ meal }: { meal: DietMeal }) {
  const { t } = useTranslation(['plans']);
  const labels = useMealTypeLabels();
  const type = labels[meal.mealType];
  return (
    <Box testID={`meal-${meal.id}`}>
      <Text variant="bodyStrong">
        {meal.label === null
          ? type
          : t('plans:builder.meals.withLabel', { label: meal.label, type })}
      </Text>
      <Text variant="secondary" tone="secondary">
        {t('plans:builder.meals.noItems')}
      </Text>
    </Box>
  );
}

/** Un día: su nombre, sus comidas por orden y, si el plan se puede editar, el formulario para añadir otra. */
function DayCard({ planId, day, editable, adding, onAddMeal, onDone }: DayCardProps) {
  const { t } = useTranslation(['plans']);
  const title = day.name ?? t('plans:builder.days.defaultName', { number: day.position + 1 });
  return (
    <Card density="pro" testID={`day-${day.id}`}>
      <Text variant="heading" accessibilityRole="header">
        {title}
      </Text>
      {day.meals.length === 0 ? (
        <Text tone="secondary">{t('plans:builder.meals.empty')}</Text>
      ) : (
        day.meals.map((meal) => <MealRow key={meal.id} meal={meal} />)
      )}
      {!editable ? null : adding ? (
        <AddMealForm planId={planId} dayId={day.id} dayTitle={title} onDone={onDone} />
      ) : (
        <Button
          testID={`add-meal-${day.id}`}
          variant="secondary"
          label={t('plans:builder.meals.add')}
          accessibilityLabel={t('plans:builder.meals.addFor', { day: title })}
          onPress={onAddMeal}
        />
      )}
    </Card>
  );
}

/**
 * El plan de un profesional (T4.8, ADR 0035): su nombre en la cabecera, el tipo y el estado, y la estructura de una DIETA: los días
 * y las comidas de cada día, con altas al final. Los alimentos de cada comida (T4.9), reordenar y borrar (T4.11) y las rutinas
 * (T4.12) llegan con sus tareas. Un plan archivado solo se consulta. El plan se lee bajo RLS: uno que no existe o es de otro
 * profesional sale como «no existe o no es tuyo», sin distinguir los casos.
 */
export function PlanScreen() {
  const { t } = useTranslation(['plans', 'errors']);
  const theme = useTheme();
  const kinds = { diet: t('plans:kinds.diet'), routine: t('plans:kinds.routine') };
  const statuses = {
    draft: t('plans:statuses.draft'),
    active: t('plans:statuses.active'),
    archived: t('plans:statuses.archived'),
  };
  const params = useLocalSearchParams<{ id: string }>();
  const id = Array.isArray(params.id) ? (params.id[0] ?? '') : params.id;
  const structure = usePlanStructure(id);
  // El día al que se está añadiendo una comida (solo uno a la vez).
  const [addingTo, setAddingTo] = useState<string | null>(null);

  const header = <StackHeader title={structure.data?.plan.name ?? t('plans:builder.title')} />;

  if (structure.data === undefined) {
    const failure: AppErrorCode | null = structure.isError
      ? mapSupabaseError(structure.error).code
      : isWaitingForNetwork(structure)
        ? 'network'
        : null;
    return (
      <>
        {header}
        <Status>
          {failure !== null ? (
            <Box gap={3}>
              <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
                {t(`errors:${failure}`)}
              </Text>
              <Button
                variant="secondary"
                label={t('plans:builder.retry')}
                onPress={() => {
                  void structure.refetch();
                }}
              />
            </Box>
          ) : (
            <Box row align="center" gap={3}>
              <ActivityIndicator color={theme.color.brand.primary} />
              <Text tone="secondary" accessibilityLiveRegion="polite">
                {t('plans:builder.loading')}
              </Text>
            </Box>
          )}
        </Status>
      </>
    );
  }

  if (structure.data === null) {
    return (
      <>
        {header}
        <Status>
          <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
            {t('plans:builder.notFound')}
          </Text>
        </Status>
      </>
    );
  }

  const { plan, days } = structure.data;
  const editable = isPlanEditable(plan);
  return (
    <>
      {header}
      <Screen density="pro">
        <Text tone="secondary" testID="plan-summary">
          {t('plans:builder.summary', { kind: kinds[plan.kind], status: statuses[plan.status] })}
        </Text>
        {!editable ? <Text tone="secondary">{t('plans:builder.archivedNotice')}</Text> : null}
        {plan.kind === 'routine' ? (
          <Text tone="secondary">{t('plans:builder.routinePlaceholder')}</Text>
        ) : (
          <>
            {days.length === 0 ? (
              <Text tone="secondary">{t('plans:builder.days.empty')}</Text>
            ) : null}
            {days.map((day) => (
              <DayCard
                key={day.id}
                planId={plan.id}
                day={day}
                editable={editable}
                adding={addingTo === day.id}
                onAddMeal={() => {
                  setAddingTo(day.id);
                }}
                onDone={() => {
                  setAddingTo(null);
                }}
              />
            ))}
            {editable ? <AddDayForm planId={plan.id} /> : null}
          </>
        )}
      </Screen>
    </>
  );
}
