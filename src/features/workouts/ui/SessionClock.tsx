import { useEffect, useState } from 'react';

import { useTranslation } from '@/core/i18n';
import { Text } from '@/ui/primitives';

import { elapsedSeconds, formatElapsed } from '../domain/elapsed';

const TICK_MS = 1000;

/**
 * El tiempo que lleva el entreno (ADR 0110), al segundo. Va en su propio componente para que solo se repinte él. No es una región viva:
 * el lector de pantalla lo dice al llegar a él, no cada segundo. Sin hora de inicio no pinta nada.
 */
export function SessionClock({ startedAt }: { startedAt: string | null }) {
  const { t } = useTranslation(['workouts']);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const interval = setInterval(() => {
      setNow(Date.now());
    }, TICK_MS);
    return () => {
      clearInterval(interval);
    };
  }, []);

  const seconds = elapsedSeconds(startedAt, now);
  if (seconds === null) {
    return null;
  }
  const time = formatElapsed(seconds);
  return (
    <Text
      variant="secondary"
      tone="secondary"
      numeric
      testID="session-elapsed"
      accessibilityRole="timer"
      accessibilityLabel={t('workouts:session.elapsed', { time })}
    >
      {time}
    </Text>
  );
}
