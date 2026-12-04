import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { mapSupabaseError, type AppErrorCode } from '@/core/errors';
import { useTranslation } from '@/core/i18n';
import { isWaitingForNetwork } from '@/core/query';
import { Box, Button, Card, Screen, StackHeader, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';

import { hasTargets, type DietTargets } from '../domain/diet-targets';
import { dayTotals, mealTotals } from '../domain/nutrition';
import { isPlanEditable, type DietMeal, type PlanDay } from '../domain/plan-structure';
import { usePlanStructure } from '../hooks/use-plan-structure';
import { MacroLine } from './MacroLine';
import { ItemRow } from './MealItems';
import { DayActions, MealActions, OptionsToggle, type PanelMode } from './StructureActions';
import {
  AddDayForm,
  AddMealForm,
  EditDayForm,
  EditMealForm,
  useMealTypeLabels,
} from './StructureForms';
import { TargetNotice } from './TargetNotice';
import { TargetsCard } from './TargetsCard';

/** Un mensaje de estado de la pantalla del plan (cargando, error con «Reintentar», no encontrado). */
function Status({ children }: { children: React.ReactNode }) {
  return <Screen density="pro">{children}</Screen>;
}

type DayCardProps = {
  planId: string;
  day: PlanDay;
  /** Su lugar en el plan (1 = el primero): el nombre que se enseña si no tiene uno («Día N»). */
  number: number;
  /** Los ids de todos los días del plan, por orden (lo que se manda a reordenar). */
  dayIds: readonly string[];
  targets: DietTargets;
  editable: boolean;
  adding: boolean;
  onAddMeal: () => void;
  onDone: () => void;
};

type MealRowProps = {
  planId: string;
  dayId: string;
  meal: DietMeal;
  /** Los ids de todas las comidas del día, por orden (lo que se manda a reordenar). */
  mealIds: readonly string[];
  editable: boolean;
};

/**
 * Una comida: su nombre, sus alimentos con la cantidad, el total de la comida (la suma de lo que copió la base de datos en
 * cada alimento, `mealTotals`) y, si el plan se puede editar, «Añadir alimento» (abre el selector) y «Opciones» (subir, bajar,
 * duplicar, editar y borrar la comida, T4.11).
 */
function MealRow({ planId, dayId, meal, mealIds, editable }: MealRowProps) {
  const { t } = useTranslation(['plans']);
  const router = useRouter();
  const labels = useMealTypeLabels();
  const [panel, setPanel] = useState<PanelMode>('closed');
  const type = labels[meal.mealType];
  const title =
    meal.label === null ? type : t('plans:builder.meals.withLabel', { label: meal.label, type });
  return (
    <Box testID={`meal-${meal.id}`} gap={2}>
      <Box row align="center" gap={2}>
        <Box flex={1}>
          <Text variant="bodyStrong">{title}</Text>
        </Box>
        {editable ? (
          <OptionsToggle
            testID={`meal-options-${meal.id}`}
            name={title}
            open={panel !== 'closed'}
            onToggle={() => {
              setPanel(panel === 'closed' ? 'actions' : 'closed');
            }}
          />
        ) : null}
      </Box>
      {editable && panel === 'actions' ? (
        <MealActions
          planId={planId}
          dayId={dayId}
          meal={meal}
          title={title}
          mealIds={mealIds}
          onEdit={() => {
            setPanel('edit');
          }}
          onDone={() => {
            setPanel('closed');
          }}
        />
      ) : null}
      {editable && panel === 'edit' ? (
        <EditMealForm
          planId={planId}
          meal={meal}
          title={title}
          onDone={() => {
            setPanel('closed');
          }}
        />
      ) : null}
      {meal.items.length === 0 ? (
        <Text variant="secondary" tone="secondary">
          {t('plans:builder.meals.noItems')}
        </Text>
      ) : (
        <>
          {meal.items.map((item) => (
            <ItemRow key={item.id} planId={planId} item={item} editable={editable} />
          ))}
          <MacroLine
            testID={`meal-total-${meal.id}`}
            label={t('plans:builder.totals.meal')}
            macros={mealTotals(meal)}
          />
        </>
      )}
      {editable ? (
        <Button
          testID={`add-item-${meal.id}`}
          variant="secondary"
          label={t('plans:builder.items.addFood')}
          accessibilityLabel={t('plans:builder.items.addTo', { meal: title })}
          onPress={() => {
            router.push(`/professional/plan/${planId}/add-food?meal=${meal.id}`);
          }}
        />
      ) : null}
    </Box>
  );
}

/**
 * Un día: su nombre, sus comidas por orden, el total del día (`dayTotals`: la suma de todos sus alimentos), el aviso si se
 * aparta de los objetivos del plan (T4.10) y, si el plan se puede editar, sus «Opciones» (subir, bajar, duplicar, editar el
 * nombre y borrar el día, T4.11) y el formulario para añadir otra comida.
 */
function DayCard({
  planId,
  day,
  number,
  dayIds,
  targets,
  editable,
  adding,
  onAddMeal,
  onDone,
}: DayCardProps) {
  const { t } = useTranslation(['plans']);
  const [panel, setPanel] = useState<PanelMode>('closed');
  // «Día N» cuenta por el lugar en la lista, no por `position`: al borrar un día quedan huecos en las posiciones.
  const title = day.name ?? t('plans:builder.days.defaultName', { number });
  const hasItems = day.meals.some((meal) => meal.items.length > 0);
  const totals = dayTotals(day);
  const mealIds = day.meals.map((meal) => meal.id);
  return (
    <Card density="pro" testID={`day-${day.id}`}>
      <Box row align="center" gap={2}>
        <Box flex={1}>
          <Text variant="heading" accessibilityRole="header">
            {title}
          </Text>
        </Box>
        {editable ? (
          <OptionsToggle
            testID={`day-options-${day.id}`}
            name={title}
            open={panel !== 'closed'}
            onToggle={() => {
              setPanel(panel === 'closed' ? 'actions' : 'closed');
            }}
          />
        ) : null}
      </Box>
      {editable && panel === 'actions' ? (
        <DayActions
          planId={planId}
          day={day}
          title={title}
          dayIds={dayIds}
          onEdit={() => {
            setPanel('edit');
          }}
          onDone={() => {
            setPanel('closed');
          }}
        />
      ) : null}
      {editable && panel === 'edit' ? (
        <EditDayForm
          planId={planId}
          day={day}
          title={title}
          onDone={() => {
            setPanel('closed');
          }}
        />
      ) : null}
      {day.meals.length === 0 ? (
        <Text tone="secondary">{t('plans:builder.meals.empty')}</Text>
      ) : (
        day.meals.map((meal) => (
          <MealRow
            key={meal.id}
            planId={planId}
            dayId={day.id}
            meal={meal}
            mealIds={mealIds}
            editable={editable}
          />
        ))
      )}
      {hasItems ? (
        <MacroLine
          testID={`day-total-${day.id}`}
          label={t('plans:builder.totals.day')}
          macros={totals}
        />
      ) : null}
      {hasItems && hasTargets(targets) ? (
        <TargetNotice testID={`day-target-${day.id}`} totals={totals} targets={targets} />
      ) : null}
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
 * El plan de un profesional (T4.8, ADR 0035): su nombre en la cabecera, el tipo y el estado, y la estructura de una DIETA: los días,
 * las comidas de cada día y los alimentos de cada comida (T4.9, ADR 0036) con los totales por comida y por día, con altas al final,
 * y los objetivos diarios con el aviso de cada día que se aparta (T4.10, ADR 0037).
 * Cada día y cada comida tienen sus «Opciones» para subirlos, bajarlos, duplicarlos, editarlos y borrarlos (T4.11, ADR 0038). Las rutinas
 * (T4.12) llegan con su tarea. Un plan archivado solo se consulta. El plan se lee bajo RLS: uno que no existe o es de otro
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

  const { plan, targets, days } = structure.data;
  const editable = isPlanEditable(plan);
  const dayIds = days.map((day) => day.id);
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
            <TargetsCard planId={plan.id} targets={targets} editable={editable} />
            {days.length === 0 ? (
              <Text tone="secondary">{t('plans:builder.days.empty')}</Text>
            ) : null}
            {days.map((day, index) => (
              <DayCard
                key={day.id}
                planId={plan.id}
                day={day}
                number={index + 1}
                dayIds={dayIds}
                targets={targets}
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
