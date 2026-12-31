import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';

import { useTranslation } from '@/core/i18n';
import { toLocalDate } from '@/core/utils/local-date';
import { useRefreshErrorToast, useToast } from '@/features/feedback';
import { Button } from '@/ui/primitives';

import { useOpenSession, useStartSession } from '../hooks/use-workout-session';
import { RoutineStatus } from './RoutineStatus';

type Props = {
  /** El día de la rutina (`plan_days.id`) que se va a entrenar: el servidor saca de él la rutina. */
  readonly dayId: string;
};

/**
 * «Empezar entreno» o «Continuar entreno» en la pantalla de un día de la rutina (T5.4, ADR 0052). Si el cliente ya empezó HOY un
 * entreno de este día y no lo ha terminado, ofrece continuar ese (nunca otro: dos entrenos en curso del mismo día se llevarían las
 * series cada uno por su lado). Hasta saber si hay uno en curso no ofrece nada (mientras lee, «cargando»; si falla, el error con
 * «Reintentar»). Empezar crea el entreno y abre su sesión; si falla, el aviso lleva el texto de su código y «Reintentar».
 */
export function StartWorkout({ dayId }: Props) {
  const { t } = useTranslation(['workouts']);
  const router = useRouter();
  const { showError } = useToast();
  // El día se mira en CADA pintado (no solo al abrir): quien abre la pantalla antes de medianoche y empieza después crea un entreno
  // con la fecha nueva, y la consulta de «continuar» tiene que buscarlo con esa, no con la de cuando se abrió.
  const today = toLocalDate();
  const open = useOpenSession(dayId, today);
  useRefreshErrorToast(open);
  const { start, isPending } = useStartSession();
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  if (open.data === undefined) {
    return <RoutineStatus query={open} />;
  }
  const openId = open.data;
  if (openId !== null) {
    return (
      <Button
        testID="continue-workout"
        icon="play"
        label={t('workouts:session.continue')}
        accessibilityHint={t('workouts:session.continueHint')}
        onPress={() => {
          router.push(`/client/workout/session/${openId}`);
        }}
        fullWidth
      />
    );
  }

  // `start` lanza el fallo (y no un callback de `mutate`): el aviso sale aunque la pantalla se haya cerrado mientras empezaba.
  const begin = async () => {
    try {
      const id = await start({ planDayId: dayId });
      if (mounted.current) {
        router.push(`/client/workout/session/${id}`);
      }
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void begin();
        },
      });
    }
  };

  return (
    <Button
      testID="start-workout"
      icon="play"
      label={t('workouts:session.start')}
      accessibilityHint={t('workouts:session.startHint')}
      onPress={() => void begin()}
      loading={isPending}
      fullWidth
    />
  );
}
