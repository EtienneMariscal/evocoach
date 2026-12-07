import { useTranslation } from '@/core/i18n';
import { formatDecimal } from '@/core/utils/format-number';
import { Box, Text } from '@/ui/primitives';

import { formatReps, type WorkoutExercise } from '../domain/routine';

/** El RPE se guarda con un decimal (`numeric(3, 1)`): «7,5». */
const RPE_DECIMALS = 1;

export type ExerciseLines = {
  /** «4 series de 6–8 reps». */
  readonly volume: string;
  /** «Descanso 120 s», o `null` si el profesional no lo fijó. */
  readonly rest: string | null;
  /** «RPE 8,5», o `null` si el profesional no lo fijó. */
  readonly rpe: string | null;
};

/** Los textos de series, repeticiones, descanso y RPE de un ejercicio (los mismos que enseña el constructor del profesional). */
export function useExerciseLines(exercise: WorkoutExercise): ExerciseLines {
  const { t } = useTranslation(['plans']);
  return {
    volume: t('plans:builder.routine.volume', {
      count: exercise.sets,
      reps: formatReps(exercise.repsMin, exercise.repsMax),
    }),
    rest:
      exercise.restSeconds === null
        ? null
        : t('plans:builder.routine.rest', { seconds: exercise.restSeconds }),
    rpe:
      exercise.targetRpe === null
        ? null
        : t('plans:builder.routine.rpe', {
            rpe: formatDecimal(exercise.targetRpe, RPE_DECIMALS),
          }),
  };
}

/** Los textos en una sola frase para el lector de pantalla: «Press banca, 4 series de 6–8 reps, Descanso 120 s». */
export function spokenLines(name: string, lines: ExerciseLines): string {
  return [name, lines.volume, lines.rest, lines.rpe]
    .filter((part): part is string => part !== null)
    .join(', ');
}

/** Las series y repeticiones, y debajo (si los hay) el descanso y el RPE. */
export function ExerciseLinesView({ lines }: { lines: ExerciseLines }) {
  return (
    <Box gap={1}>
      <Text variant="bodyStrong">{lines.volume}</Text>
      {lines.rest === null && lines.rpe === null ? null : (
        <Box row wrap gap={3}>
          {lines.rest === null ? null : (
            <Text variant="secondary" tone="secondary">
              {lines.rest}
            </Text>
          )}
          {lines.rpe === null ? null : (
            <Text variant="secondary" tone="secondary">
              {lines.rpe}
            </Text>
          )}
        </Box>
      )}
    </Box>
  );
}
