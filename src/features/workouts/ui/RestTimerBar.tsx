import { useTranslation } from '@/core/i18n';
import { Box, Button, Card, Text } from '@/ui/primitives';

import { REST_EXTEND_SECONDS, formatClock } from '../domain/rest-timer';
import type { RestTimer } from '../hooks/use-rest-timer';

/**
 * El descanso entre series en marcha (T5.4, ADR 0052): el reloj grande, «Sumar 15 s» y «Saltar descanso». Sin descanso en
 * marcha no pinta nada. Al llegar a cero dice «Descanso terminado» y se queda hasta que se salte o empiece otro: el estado va en
 * TEXTO (no solo en el reloj) y es una región viva, así que el lector de pantalla lo anuncia UNA vez al terminar. El reloj en sí
 * no es región viva: anunciar cada segundo sería inaguantable.
 */
export function RestTimerBar({ timer }: { timer: RestTimer }) {
  const { t } = useTranslation(['workouts']);
  if (timer.remaining === null) {
    return null;
  }
  const finished = timer.remaining === 0;
  const clock = formatClock(timer.remaining);
  return (
    <Card testID="rest-timer">
      <Box row wrap align="center" justify="space-between" gap={3}>
        <Box gap={1}>
          <Text variant="label" tone="secondary" accessibilityLiveRegion="polite">
            {finished ? t('workouts:session.rest.finished') : t('workouts:session.rest.running')}
          </Text>
          <Text
            variant="numberLarge"
            testID="rest-timer-clock"
            accessibilityRole="timer"
            accessibilityLabel={t('workouts:session.rest.spoken', { time: clock })}
          >
            {clock}
          </Text>
        </Box>
        <Box row wrap gap={2}>
          <Button
            testID="rest-timer-extend"
            variant="secondary"
            label={t('workouts:session.rest.extend', { seconds: REST_EXTEND_SECONDS })}
            onPress={timer.extend}
          />
          <Button
            testID="rest-timer-skip"
            variant="secondary"
            label={t('workouts:session.rest.skip')}
            onPress={timer.skip}
          />
        </Box>
      </Box>
    </Card>
  );
}
