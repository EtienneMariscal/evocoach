import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { Box, Button, ProgressBar, Text } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import { REST_STEP_SECONDS, formatClock } from '../domain/rest-timer';
import type { RestTimer } from '../hooks/use-rest-timer';

const useStyles = createStyles((theme) => ({
  bar: {
    borderTopWidth: theme.borderWidth.default,
    borderTopColor: theme.color.border.subtle,
    backgroundColor: theme.color.bg.canvas,
    paddingHorizontal: theme.density.pro.margin,
    paddingVertical: theme.space[3],
    gap: theme.space[3],
  },
}));

/**
 * El descanso entre series en marcha (T5.4, ADR 0052), fijo bajo la lista (ADR 0109): el reloj grande, «−15 s», «+15 s», «Saltar» y cuánto queda en una barra. Sin
 * descanso en marcha no pinta nada. Al llegar a cero dice «Descanso terminado» y se queda hasta que se salte o empiece otro: el estado va en
 * TEXTO (no solo en el reloj) y es una región viva, así que el lector de pantalla lo anuncia UNA vez al terminar. El reloj en sí
 * no es región viva: anunciar cada segundo sería inaguantable.
 */
export function RestTimerBar({ timer }: { timer: RestTimer }) {
  const { t } = useTranslation(['workouts']);
  const styles = useStyles();
  if (timer.remaining === null) {
    return null;
  }
  const finished = timer.remaining === 0;
  const clock = formatClock(timer.remaining);
  const seconds = REST_STEP_SECONDS;
  return (
    <View testID="rest-timer" style={styles.bar}>
      <Box row wrap align="center" justify="space-between" gap={1}>
        <Box>
          <Text variant="label" tone="secondary" accessibilityLiveRegion="polite">
            {finished ? t('workouts:session.rest.finished') : t('workouts:session.rest.running')}
          </Text>
          <Text
            variant="numberLarge"
            numeric
            testID="rest-timer-clock"
            accessibilityRole="timer"
            accessibilityLabel={t('workouts:session.rest.spoken', { time: clock })}
          >
            {clock}
          </Text>
        </Box>
        <Box row wrap gap={1}>
          <Button
            testID="rest-timer-reduce"
            variant="secondary"
            label={t('workouts:session.rest.reduce', { seconds })}
            accessibilityLabel={t('workouts:session.rest.reduceFor', { seconds })}
            onPress={timer.reduce}
            disabled={finished}
            oneLine
          />
          <Button
            testID="rest-timer-extend"
            variant="secondary"
            label={t('workouts:session.rest.extend', { seconds })}
            accessibilityLabel={t('workouts:session.rest.extendFor', { seconds })}
            onPress={timer.extend}
            oneLine
          />
          <Button
            testID="rest-timer-skip"
            variant="ghost"
            label={t('workouts:session.rest.skip')}
            accessibilityLabel={t('workouts:session.rest.skipFor')}
            onPress={timer.skip}
            oneLine
          />
        </Box>
      </Box>
      <ProgressBar
        testID="rest-timer-bar"
        ratio={timer.total === 0 ? 0 : timer.remaining / timer.total}
        accent={false}
      />
    </View>
  );
}
