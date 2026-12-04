import { Alert } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { useToast } from '@/features/feedback';
import { Box, Button } from '@/ui/primitives';

import { moveId, type DietMeal, type MoveDirection, type PlanDay } from '../domain/plan-structure';
import {
  useDeleteDay,
  useDeleteMeal,
  useDuplicateDay,
  useDuplicateMeal,
  useReorderDays,
  useReorderMeals,
} from '../hooks/use-plan-structure';

/** Lo que enseña un día o una comida: nada, sus opciones (mover, duplicar, editar, borrar) o su formulario de edición. */
export type PanelMode = 'closed' | 'actions' | 'edit';

type OptionsToggleProps = {
  testID: string;
  /** El nombre de lo que se abre, para el lector de pantalla: «Opciones de Lunes». */
  name: string;
  open: boolean;
  onToggle: () => void;
};

/** El botón de cada día y comida que abre y cierra sus opciones: así la pantalla no lleva cinco botones por fila. */
export function OptionsToggle({ testID, name, open, onToggle }: OptionsToggleProps) {
  const { t } = useTranslation(['plans']);
  return (
    <Button
      testID={testID}
      variant="ghost"
      label={open ? t('plans:builder.actions.close') : t('plans:builder.actions.open')}
      accessibilityLabel={
        open
          ? t('plans:builder.actions.closeFor', { name })
          : t('plans:builder.actions.openFor', { name })
      }
      onPress={onToggle}
    />
  );
}

type ActionBarProps = {
  testID: string;
  name: string;
  canMoveUp: boolean;
  canMoveDown: boolean;
  /** Mientras se escribe, ningún botón se puede volver a pulsar; duplicar y borrar, que tardan más, muestran su progreso. */
  busy: boolean;
  pending: 'duplicate' | 'delete' | null;
  onMove: (direction: MoveDirection) => void;
  onDuplicate: () => void;
  onEdit: () => void;
  onDelete: () => void;
};

/** Los cinco botones de un día o una comida. Subir y bajar se desactivan en los extremos (el estado se lee, no solo se ve). */
function ActionBar(props: ActionBarProps) {
  const { t } = useTranslation(['plans']);
  const { testID, name, busy, pending } = props;
  return (
    <Box row wrap gap={2} testID={testID}>
      <Button
        testID={`${testID}-up`}
        variant="secondary"
        label={t('plans:builder.actions.up')}
        accessibilityLabel={t('plans:builder.actions.upFor', { name })}
        disabled={!props.canMoveUp || busy}
        onPress={() => {
          props.onMove('up');
        }}
      />
      <Button
        testID={`${testID}-down`}
        variant="secondary"
        label={t('plans:builder.actions.down')}
        accessibilityLabel={t('plans:builder.actions.downFor', { name })}
        disabled={!props.canMoveDown || busy}
        onPress={() => {
          props.onMove('down');
        }}
      />
      <Button
        testID={`${testID}-duplicate`}
        variant="secondary"
        label={t('plans:builder.actions.duplicate')}
        accessibilityLabel={t('plans:builder.actions.duplicateFor', { name })}
        disabled={busy}
        loading={pending === 'duplicate'}
        onPress={props.onDuplicate}
      />
      <Button
        testID={`${testID}-edit`}
        variant="secondary"
        label={t('plans:builder.actions.edit')}
        accessibilityLabel={t('plans:builder.actions.editFor', { name })}
        disabled={busy}
        onPress={props.onEdit}
      />
      <Button
        testID={`${testID}-delete`}
        variant="danger"
        label={t('plans:builder.actions.delete')}
        accessibilityLabel={t('plans:builder.actions.deleteFor', { name })}
        disabled={busy}
        loading={pending === 'delete'}
        onPress={props.onDelete}
      />
    </Box>
  );
}

type DayActionsProps = {
  planId: string;
  day: PlanDay;
  /** El nombre del día (o «Día N»). */
  title: string;
  /** Los ids de TODOS los días del plan, por orden: lo que se manda a reordenar. */
  dayIds: readonly string[];
  onEdit: () => void;
  /** Se llama al terminar de duplicar (el día nuevo aparece detrás del original). */
  onDone: () => void;
};

/**
 * Las opciones de un día (T4.11, ADR 0038): subir o bajar una posición (manda la lista completa a la RPC atómica), duplicarlo con
 * sus comidas y alimentos o sus ejercicios, editar su nombre o borrarlo (con confirmación: se lleva todo lo que tiene dentro y no se puede
 * deshacer). Un error sale como aviso con su texto; si es de red, con «Reintentar». Tras escribir, la pantalla vuelve a leer el plan.
 */
export function DayActions({ planId, day, title, dayIds, onEdit, onDone }: DayActionsProps) {
  const { t } = useTranslation(['plans']);
  const { showError } = useToast();
  const reorder = useReorderDays(planId);
  const duplicate = useDuplicateDay(planId);
  const remove = useDeleteDay(planId);
  const index = dayIds.indexOf(day.id);

  const move = (direction: MoveDirection) => {
    const order = moveId(dayIds, day.id, direction);
    if (order === null) {
      return;
    }
    reorder.mutate(
      { dayIds: order },
      {
        onError: (error) => {
          showError(error, {
            onRetry: () => {
              move(direction);
            },
          });
        },
      },
    );
  };

  const copy = () => {
    duplicate.mutate(
      { dayId: day.id },
      {
        onSuccess: onDone,
        onError: (error) => {
          showError(error, { onRetry: copy });
        },
      },
    );
  };

  const deleteDay = () => {
    remove.mutate(
      { dayId: day.id },
      {
        onError: (error) => {
          showError(error, { onRetry: deleteDay });
        },
      },
    );
  };

  const confirmDelete = () => {
    // De un día cuelgan comidas (dieta) o ejercicios (rutina), nunca las dos: se dice lo que se va con él.
    const meals = day.meals.length;
    const exercises = day.exercises.length;
    Alert.alert(
      t('plans:builder.days.deleteTitle'),
      exercises > 0
        ? t('plans:builder.days.deleteExercises', { name: title, count: exercises })
        : meals === 0
          ? t('plans:builder.days.deleteEmpty', { name: title })
          : t('plans:builder.days.deleteMessage', { name: title, count: meals }),
      [
        { text: t('plans:builder.actions.cancel'), style: 'cancel' },
        { text: t('plans:builder.actions.delete'), style: 'destructive', onPress: deleteDay },
      ],
    );
  };

  return (
    <ActionBar
      testID={`day-actions-${day.id}`}
      name={title}
      canMoveUp={index > 0}
      canMoveDown={index !== -1 && index < dayIds.length - 1}
      busy={reorder.isPending || duplicate.isPending || remove.isPending}
      pending={duplicate.isPending ? 'duplicate' : remove.isPending ? 'delete' : null}
      onMove={move}
      onDuplicate={copy}
      onEdit={onEdit}
      onDelete={confirmDelete}
    />
  );
}

type MealActionsProps = {
  planId: string;
  dayId: string;
  meal: DietMeal;
  /** El nombre de la comida (con su tipo). */
  title: string;
  /** Los ids de TODAS las comidas del día, por orden: lo que se manda a reordenar. */
  mealIds: readonly string[];
  onEdit: () => void;
  onDone: () => void;
};

/** Las opciones de una comida (T4.11): igual que las de un día, con sus alimentos dentro. */
export function MealActions({
  planId,
  dayId,
  meal,
  title,
  mealIds,
  onEdit,
  onDone,
}: MealActionsProps) {
  const { t } = useTranslation(['plans']);
  const { showError } = useToast();
  const reorder = useReorderMeals(planId);
  const duplicate = useDuplicateMeal(planId);
  const remove = useDeleteMeal(planId);
  const index = mealIds.indexOf(meal.id);

  const move = (direction: MoveDirection) => {
    const order = moveId(mealIds, meal.id, direction);
    if (order === null) {
      return;
    }
    reorder.mutate(
      { dayId, mealIds: order },
      {
        onError: (error) => {
          showError(error, {
            onRetry: () => {
              move(direction);
            },
          });
        },
      },
    );
  };

  const copy = () => {
    duplicate.mutate(
      { mealId: meal.id },
      {
        onSuccess: onDone,
        onError: (error) => {
          showError(error, { onRetry: copy });
        },
      },
    );
  };

  const deleteMeal = () => {
    remove.mutate(
      { mealId: meal.id },
      {
        onError: (error) => {
          showError(error, { onRetry: deleteMeal });
        },
      },
    );
  };

  const confirmDelete = () => {
    const items = meal.items.length;
    Alert.alert(
      t('plans:builder.meals.deleteTitle'),
      items === 0
        ? t('plans:builder.meals.deleteEmpty', { name: title })
        : t('plans:builder.meals.deleteMessage', { name: title, count: items }),
      [
        { text: t('plans:builder.actions.cancel'), style: 'cancel' },
        { text: t('plans:builder.actions.delete'), style: 'destructive', onPress: deleteMeal },
      ],
    );
  };

  return (
    <ActionBar
      testID={`meal-actions-${meal.id}`}
      name={title}
      canMoveUp={index > 0}
      canMoveDown={index !== -1 && index < mealIds.length - 1}
      busy={reorder.isPending || duplicate.isPending || remove.isPending}
      pending={duplicate.isPending ? 'duplicate' : remove.isPending ? 'delete' : null}
      onMove={move}
      onDuplicate={copy}
      onEdit={onEdit}
      onDelete={confirmDelete}
    />
  );
}
