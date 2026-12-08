import { useRouter } from 'expo-router';
import { useState } from 'react';

import { useTranslation } from '@/core/i18n';
import { formatLocalDay } from '@/core/utils/format-date';
import { Box, Button, Card, Text } from '@/ui/primitives';

import type { LastTime } from '../domain/last-time';
import type { WorkoutExercise } from '../domain/routine';
import { MAX_SET_INDEX, rowCount, setAt, setsOfExercise, type SetLog } from '../domain/session';
import { ExerciseLinesView } from './ExerciseLinesView';
import { spokenLines, useExerciseLines } from './exercise-lines';
import { SetRow } from './SetRow';
import { joinSets, useSetText } from './set-text';

type Props = {
  readonly logId: string;
  readonly exercise: WorkoutExercise;
  /** Todas las series registradas del entreno (esta tarjeta mira las de su ejercicio). */
  readonly sets: readonly SetLog[];
  /** Lo que se hizo de este ejercicio la última vez que se hizo (un entreno anterior terminado), si se sabe. */
  readonly lastTime: LastTime | null;
  readonly onNewSetSaved: (restSeconds: number | null) => void;
};

/**
 * Un ejercicio del entreno en curso (T5.4, ADR 0052): lo que toca (series, repeticiones, descanso, RPE, nota), la última vez que
 * se hizo (T5.5, ADR 0054: la fecha y las series, para tenerlas delante; no se rellenan solas), una fila por serie y «Añadir una
 * serie» para hacer más de las que tocaban. Si ya hay series registradas con un número mayor que las planificadas, sus filas se
 * enseñan igual. «Ver la ficha» abre la del ejercicio (instrucciones, vídeo) sin perder el entreno.
 */
export function ExerciseSets({ logId, exercise, sets, lastTime, onNewSetSaved }: Props) {
  const { t } = useTranslation(['workouts']);
  const router = useRouter();
  const setText = useSetText();
  const lines = useExerciseLines(exercise);
  const [extra, setExtra] = useState(0);
  const mine = setsOfExercise(sets, exercise.id);
  const rows = rowCount(exercise.sets, extra, mine);
  const indexes = Array.from({ length: rows }, (_unused, position) => position + 1);

  return (
    <Card testID={`session-exercise-${exercise.id}`}>
      <Box
        gap={1}
        accessible
        accessibilityRole="header"
        accessibilityLabel={spokenLines(exercise.name, lines)}
      >
        <Text variant="heading">{exercise.name}</Text>
        <ExerciseLinesView lines={lines} />
      </Box>
      {exercise.notes === null ? null : (
        <Text variant="secondary" tone="secondary">
          {exercise.notes}
        </Text>
      )}
      {lastTime === null ? null : (
        <Text variant="secondary" tone="secondary" testID={`last-time-${exercise.id}`}>
          {t('workouts:lastTime.line', {
            date: formatLocalDay(lastTime.localDate),
            sets: joinSets(lastTime.sets.map(setText)),
          })}
        </Text>
      )}
      {indexes.map((setIndex) => (
        <SetRow
          key={setIndex}
          logId={logId}
          exercise={exercise}
          setIndex={setIndex}
          saved={setAt(mine, exercise.id, setIndex)}
          onNewSetSaved={onNewSetSaved}
        />
      ))}
      <Box row wrap gap={2}>
        {rows >= MAX_SET_INDEX ? null : (
          <Button
            testID={`session-add-set-${exercise.id}`}
            variant="secondary"
            label={t('workouts:session.set.add')}
            accessibilityLabel={t('workouts:session.set.addFor', { name: exercise.name })}
            onPress={() => {
              setExtra((value) => value + 1);
            }}
          />
        )}
        <Button
          testID={`session-sheet-${exercise.id}`}
          variant="secondary"
          label={t('workouts:session.sheet')}
          accessibilityLabel={t('workouts:session.sheetLabel', { name: exercise.name })}
          onPress={() => {
            router.push(`/client/workout/exercise/${exercise.id}`);
          }}
        />
      </Box>
    </Card>
  );
}
