import { useTranslation } from '@/core/i18n';
import { useToast } from '@/features/feedback';
import { Box, Button } from '@/ui/primitives';

import { moveId, type MoveDirection } from '../domain/plan-structure';
import { useDuplicateExercise, useReorderExercises } from '../hooks/use-plan-structure';

type Props = {
  planId: string;
  dayId: string;
  exerciseRowId: string;
  /** El nombre del ejercicio, para el lector de pantalla: «Subir Press banca». */
  name: string;
  /** Los ids de TODOS los ejercicios del día, por orden: lo que se manda a reordenar. */
  exerciseIds: readonly string[];
  /** Se llama al terminar de duplicar (la copia aparece detrás del original). */
  onDone: () => void;
};

/**
 * Subir, bajar y duplicar un ejercicio de un día de rutina (T4.13, ADR 0040), como las opciones de un día o una comida (ADR 0038):
 * mover manda la lista completa a la RPC atómica y duplicar copia el ejercicio con sus detalles justo después. Subir y bajar se
 * desactivan en los extremos y mientras se escribe, ningún botón se puede volver a pulsar. Un error sale como aviso con su texto; si
 * es de red, con «Reintentar». Tras escribir, la pantalla vuelve a leer el plan.
 */
export function ExerciseOrderActions({
  planId,
  dayId,
  exerciseRowId,
  name,
  exerciseIds,
  onDone,
}: Props) {
  const { t } = useTranslation(['plans']);
  const { showError } = useToast();
  const reorder = useReorderExercises(planId);
  const duplicate = useDuplicateExercise(planId);
  const index = exerciseIds.indexOf(exerciseRowId);
  const busy = reorder.isPending || duplicate.isPending;
  const testID = `exercise-actions-${exerciseRowId}`;

  const move = (direction: MoveDirection) => {
    const order = moveId(exerciseIds, exerciseRowId, direction);
    if (order === null) {
      return;
    }
    reorder.mutate(
      { dayId, exerciseIds: order },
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
      { exerciseRowId },
      {
        onSuccess: onDone,
        onError: (error) => {
          showError(error, { onRetry: copy });
        },
      },
    );
  };

  return (
    <Box row wrap gap={2} testID={testID}>
      <Button
        testID={`${testID}-up`}
        variant="secondary"
        label={t('plans:builder.actions.up')}
        accessibilityLabel={t('plans:builder.actions.upFor', { name })}
        disabled={index <= 0 || busy}
        onPress={() => {
          move('up');
        }}
      />
      <Button
        testID={`${testID}-down`}
        variant="secondary"
        label={t('plans:builder.actions.down')}
        accessibilityLabel={t('plans:builder.actions.downFor', { name })}
        disabled={index === -1 || index >= exerciseIds.length - 1 || busy}
        onPress={() => {
          move('down');
        }}
      />
      <Button
        testID={`${testID}-duplicate`}
        variant="secondary"
        label={t('plans:builder.actions.duplicate')}
        accessibilityLabel={t('plans:builder.actions.duplicateFor', { name })}
        disabled={busy}
        loading={duplicate.isPending}
        onPress={copy}
      />
    </Box>
  );
}
