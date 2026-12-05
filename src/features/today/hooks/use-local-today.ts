import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { toLocalDate } from '@/core/utils/local-date';

/**
 * El día de hoy (`YYYY-MM-DD`, del dispositivo) para «Hoy» (T5.1). Se vuelve a calcular al recuperar el foco la pestaña y al volver
 * la app a primer plano: una app que pasó la noche en segundo plano sigue viva con la pantalla montada y, si la dieta no ha cambiado,
 * nada la volvería a renderizar y seguiría enseñando el día de ayer. No hay temporizador de medianoche (Android no los garantiza en
 * segundo plano, y mirar la pantalla justo al cambiar de día es el caso raro): en ese caso cambia al volver a entrar en ella.
 */
export function useLocalToday(): string {
  const [today, setToday] = useState(() => toLocalDate());
  const refresh = useCallback(() => {
    setToday(toLocalDate());
  }, []);
  useFocusEffect(refresh);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        refresh();
      }
    });
    return () => {
      subscription.remove();
    };
  }, [refresh]);
  return today;
}
