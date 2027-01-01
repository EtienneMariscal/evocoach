import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Alert } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { useToast } from '@/features/feedback';
import { Box, Button, Card, Text } from '@/ui/primitives';

import { canFinish } from '../domain/finish';
import type { WorkoutSession } from '../domain/session';
import { useDiscardSession, useFinishSession, useIsSavingSets } from '../hooks/use-workout-session';

/**
 * «Terminar entreno» y «Descartar entreno» al final de la sesión en curso (T5.5, ADR 0054). Terminar pide confirmación (después ya no
 * se cambian las series), guarda la hora de ahora y deja que la pantalla pase al resumen. Sin ninguna serie registrada no se puede
 * terminar (no habría nada que contar) y el texto lo dice; sí se puede descartar, que borra el entreno y sus series (con
 * confirmación: no se deshace) y vuelve a «Hoy». Mientras se guarda una serie o hay otra escritura en marcha, los dos botones
 * esperan: terminar a mitad dejaría esa serie fuera del resumen. Un fallo enseña el aviso con el texto de su código y «Reintentar».
 */
export function FinishWorkout({
  session,
  isLast,
}: {
  session: WorkoutSession;
  /** En el último ejercicio terminar es lo principal; antes lo es pasar al siguiente (ADR 0110). */
  isLast: boolean;
}) {
  const { t } = useTranslation(['workouts']);
  const router = useRouter();
  const { showError } = useToast();
  const { finish, isPending: finishing } = useFinishSession();
  const { discard, isPending: discarding } = useDiscardSession();
  const savingSets = useIsSavingSets();
  const mounted = useRef(true);
  const ready = canFinish(session.sets);
  const busy = finishing || discarding || savingSets;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // `finish` lanza el fallo (y no un callback de `mutate`): el aviso sale aunque la pantalla se haya cerrado mientras se guardaba.
  const finishNow = async () => {
    try {
      await finish(session);
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void finishNow();
        },
      });
    }
  };
  const confirmFinish = () => {
    Alert.alert(t('workouts:finish.confirmTitle'), t('workouts:finish.confirmMessage'), [
      { text: t('workouts:finish.cancel'), style: 'cancel' },
      {
        text: t('workouts:finish.confirm'),
        onPress: () => {
          void finishNow();
        },
      },
    ]);
  };

  const discardNow = async () => {
    try {
      await discard(session);
      if (mounted.current) {
        router.dismissTo('/client');
      }
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void discardNow();
        },
      });
    }
  };
  const confirmDiscard = () => {
    Alert.alert(t('workouts:finish.discardTitle'), t('workouts:finish.discardMessage'), [
      { text: t('workouts:finish.cancel'), style: 'cancel' },
      {
        text: t('workouts:finish.discardConfirm'),
        style: 'destructive',
        onPress: () => {
          void discardNow();
        },
      },
    ]);
  };

  return (
    <Card testID="finish-workout">
      <Box gap={3}>
        {ready ? null : (
          <Text tone="secondary" testID="finish-workout-needs-sets">
            {t('workouts:finish.needSets')}
          </Text>
        )}
        <Button
          testID="finish-workout-button"
          variant={isLast ? 'primary' : 'secondary'}
          label={t('workouts:finish.action')}
          accessibilityHint={t('workouts:finish.actionHint')}
          onPress={confirmFinish}
          loading={finishing}
          disabled={!ready || busy}
          fullWidth
        />
        <Button
          testID="discard-workout-button"
          variant={isLast ? 'secondary' : 'ghost'}
          label={t('workouts:finish.discard')}
          accessibilityHint={t('workouts:finish.discardHint')}
          onPress={confirmDiscard}
          loading={discarding}
          disabled={busy}
          fullWidth
        />
      </Box>
    </Card>
  );
}
