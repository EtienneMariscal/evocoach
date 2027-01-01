import { useRef, useState } from 'react';
import { Keyboard, ScrollView, View, type ScrollViewInstance } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { Box, ProgressSteps, Text } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import type { WorkoutDay } from '../domain/routine';
import { startExercise, type WorkoutSession } from '../domain/session';
import { useRestTimer } from '../hooks/use-rest-timer';
import { FinishWorkout } from './FinishWorkout';
import { RestTimerBar } from './RestTimerBar';
import { SessionClock } from './SessionClock';
import { SessionExercises } from './SessionExercises';
import { SessionNav } from './SessionNav';
import { useSetTableFits } from './SetTable';

const useStyles = createStyles((theme) => ({
  content: { padding: theme.density.client.margin },
  step: { flexShrink: 1 },
  footer: {
    borderTopWidth: theme.borderWidth.default,
    borderTopColor: theme.color.border.subtle,
    backgroundColor: theme.color.bg.canvas,
    paddingHorizontal: theme.density.pro.margin,
    paddingVertical: theme.space[3],
    gap: theme.space[3],
  },
}));

/**
 * El entreno en curso, un ejercicio cada vez (ADR 0110): por cuál se va, el tiempo que se lleva, el ejercicio con sus series y, al final,
 * terminar o descartar. Se abre por el primer ejercicio al que le faltan series. Abajo, fijos, el descanso y «Siguiente ejercicio»; con la
 * letra grande lo segundo baja con el contenido, para no comerse la pantalla.
 */
export function ActiveWorkout({ session, day }: { session: WorkoutSession; day: WorkoutDay }) {
  const { t } = useTranslation(['workouts']);
  const styles = useStyles();
  const timer = useRestTimer();
  const fits = useSetTableFits();
  const scroll = useRef<ScrollViewInstance>(null);
  const { exercises } = day;
  const [chosen, setChosen] = useState(() => startExercise(exercises, session.sets));
  // La rutina puede volver a leerse con menos ejercicios.
  const index = Math.max(0, Math.min(chosen, exercises.length - 1));
  const exercise = exercises[index];
  const isLast = index >= exercises.length - 1;

  const nav =
    exercises.length > 1 ? (
      <SessionNav
        exercises={exercises}
        index={index}
        stacked={!fits}
        onChange={(to) => {
          Keyboard.dismiss();
          setChosen(to);
          scroll.current?.scrollTo({ y: 0, animated: false });
        }}
      />
    ) : null;
  const fixedNav = fits ? nav : null;

  return (
    <>
      <ScrollView
        ref={scroll}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        testID="workout-session-scroll"
      >
        <Box gap={6} style={styles.content}>
          <Box gap={2}>
            <Box row wrap align="center" justify="space-between" gap={2}>
              {exercise === undefined ? null : (
                <View style={styles.step}>
                  <Text
                    variant="label"
                    tone="secondary"
                    testID="session-step"
                    // Al cambiar de ejercicio, el lector de pantalla dice a cuál se ha llegado.
                    accessibilityLiveRegion="polite"
                    accessibilityLabel={t('workouts:session.stepFor', {
                      number: index + 1,
                      total: exercises.length,
                      name: exercise.name,
                    })}
                  >
                    {t('workouts:session.step', { number: index + 1, total: exercises.length })}
                  </Text>
                </View>
              )}
              <SessionClock startedAt={session.startedAt} />
            </Box>
            {exercises.length > 1 ? (
              <ProgressSteps current={index + 1} total={exercises.length} testID="session-steps" />
            ) : null}
          </Box>
          <SessionExercises
            logId={session.id}
            day={day}
            visibleId={exercise?.id}
            sets={session.sets}
            timer={timer}
          />
          {fits ? null : nav}
          <FinishWorkout session={session} isLast={isLast} />
        </Box>
      </ScrollView>
      {timer.remaining === null && fixedNav === null ? null : (
        <View style={styles.footer}>
          <RestTimerBar timer={timer} />
          {fixedNav}
        </View>
      )}
    </>
  );
}
