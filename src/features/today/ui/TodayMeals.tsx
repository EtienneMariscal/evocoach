import type { UseQueryResult } from '@tanstack/react-query';

import { useTranslation } from '@/core/i18n';
import { formatDecimal } from '@/core/utils/format-number';
import { dayTotals, MacroLine, mealTotals } from '@/features/plans';
import { Box, Button, Card, Checkbox, Text } from '@/ui/primitives';

import { isMealDone, type MealCompletion } from '../domain/meal-completions';
import type { MealType, TodayDay, TodayMeal, TodayPlan } from '../domain/today-plan';
import { useMealCompletions, useSetMealDone } from '../hooks/use-meal-completions';
import { queryFailureCode } from './query-failure';

/** Los nombres de los tipos de comida (los mismos textos que enseña el profesional al montarlas). */
function useMealTypeLabels(): Record<MealType, string> {
  const { t } = useTranslation(['plans']);
  return {
    breakfast: t('plans:mealTypes.breakfast'),
    mid_morning: t('plans:mealTypes.mid_morning'),
    lunch: t('plans:mealTypes.lunch'),
    snack: t('plans:mealTypes.snack'),
    dinner: t('plans:mealTypes.dinner'),
    other: t('plans:mealTypes.other'),
  };
}

type MealCardProps = {
  meal: TodayMeal;
  done: boolean;
  /** Mientras no se sabe qué hay marcado (leyendo, o sin poder leerlo) no se puede marcar: se duplicaría o se pisaría. */
  disabled: boolean;
  onDoneChange: (done: boolean) => void;
};

/** Una comida del día: su nombre, sus alimentos con la cantidad y las kcal, lo que suma y la casilla de «hecha». */
function MealCard({ meal, done, disabled, onDoneChange }: MealCardProps) {
  const { t } = useTranslation(['today', 'plans']);
  const labels = useMealTypeLabels();
  const type = labels[meal.mealType];
  const title =
    meal.label === null ? type : t('plans:builder.meals.withLabel', { label: meal.label, type });
  return (
    <Card>
      <Text variant="heading">{title}</Text>
      {meal.items.length === 0 ? (
        <Text tone="secondary">{t('today:meal.empty')}</Text>
      ) : (
        <>
          {meal.items.map((item) => (
            <Box key={item.id} gap={1}>
              <Text>{item.foodName}</Text>
              <Text variant="secondary" tone="secondary">
                {t('plans:builder.items.row', {
                  quantity: formatDecimal(item.quantityG, 2),
                  kcal: formatDecimal(item.kcal, 0),
                })}
              </Text>
            </Box>
          ))}
          <MacroLine label={t('plans:builder.totals.meal')} macros={mealTotals(meal)} />
        </>
      )}
      <Checkbox
        label={t('today:meal.markDone', { meal: title })}
        checked={done}
        disabled={disabled}
        onCheckedChange={onDoneChange}
      />
    </Card>
  );
}

/** Por qué no se pueden leer las marcas del día, con «Reintentar». Nada mientras leen o si ya están leídas. */
function CompletionsNotice({ query }: { query: UseQueryResult<readonly MealCompletion[]> }) {
  const { t } = useTranslation(['today', 'errors']);
  const failure = queryFailureCode(query);
  if (failure === null) {
    return null;
  }
  return (
    <Box gap={3}>
      <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
        {t('today:completions.failed', { reason: t(`errors:${failure}`) })}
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

type DayProps = {
  plan: TodayPlan;
  day: TodayDay;
  /** El lugar del día en el plan (empieza en 1). */
  number: number;
  /** El día del dispositivo (`YYYY-MM-DD`): el de las marcas que se leen y se escriben. */
  today: string;
};

/** El día que toca hoy: el nombre de la dieta, qué día es, sus comidas (que se marcan como hechas) y el total del día. */
export function TodayMeals({ plan, day, number, today }: DayProps) {
  const { t } = useTranslation(['today', 'plans']);
  const completions = useMealCompletions(today);
  const setMealDone = useSetMealDone();
  const marked = completions.data;
  const count = plan.days.length;
  const dayTitle = day.name ?? t('plans:builder.days.defaultName', { number });
  const subtitle = count > 1 ? t('today:day.ofCount', { day: dayTitle, number, count }) : day.name;
  const hasItems = day.meals.some((meal) => meal.items.length > 0);
  return (
    <Box gap={4}>
      <Box gap={1}>
        <Text variant="title">{plan.name}</Text>
        {subtitle === null ? null : <Text tone="secondary">{subtitle}</Text>}
      </Box>
      {day.meals.length === 0 ? (
        <Text tone="secondary">{t('today:day.noMeals')}</Text>
      ) : (
        <>
          <CompletionsNotice query={completions} />
          {day.meals.map((meal) => (
            <MealCard
              key={meal.id}
              meal={meal}
              done={marked !== undefined && isMealDone(marked, meal.id)}
              disabled={marked === undefined}
              onDoneChange={(done) => {
                setMealDone({ planId: plan.id, mealId: meal.id, localDate: today, done });
              }}
            />
          ))}
        </>
      )}
      {hasItems ? (
        <MacroLine label={t('plans:builder.totals.day')} macros={dayTotals(day)} />
      ) : null}
    </Box>
  );
}
