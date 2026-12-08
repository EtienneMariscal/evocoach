import { useEffect } from 'react';
import { ActivityIndicator } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { useToast } from '@/features/feedback';
import { Box, Button, Card, Screen, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';

import { useWeek } from '../hooks/use-week';
import { AdherenceCard } from './AdherenceCard';
import { StatusMark } from './StatusMark';
import { WeekDayCard } from './WeekDayCard';

/** Entrenos de la semana por cuota: «Entrenos de esta semana: 2 de 3», con el signo de hecho al cumplirla. */
function QuotaLine({ done, planned }: { done: number; planned: number }) {
  const { t } = useTranslation(['week']);
  const met = done >= planned;
  return (
    <Box row gap={2} testID="week-quota">
      {met ? <StatusMark glyph="✓" tone="success" testID="week-quota-mark" /> : null}
      <Box flex={1}>
        <Text tone={met ? 'success' : 'secondary'} variant="bodyStrong" testID="week-quota-text">
          {t('week:quota', { done, planned })}
        </Text>
      </Box>
    </Box>
  );
}

/**
 * La pestaña «Plan» del cliente (T5.9, ADR 0056): cómo lleva los últimos siete días (hasta ayer) y, debajo, los siete días de la
 * semana con las comidas de cada uno y su entreno. Es solo de lectura: marcar comidas y entrenar se hace en «Hoy». Sin datos aún
 * enseña la carga o el fallo con «Reintentar» (nunca «cargando» sin red); con ellos, un refresco que falla deja lo ya leído y avisa.
 */
export function WeekScreen() {
  const { t } = useTranslation(['week', 'errors']);
  const theme = useTheme();
  const { state, retry } = useWeek();
  const { showError } = useToast();

  const refreshError = state.kind === 'ready' ? state.refreshError : null;
  useEffect(() => {
    if (refreshError !== null) {
      showError(refreshError, { onRetry: retry });
    }
  }, [refreshError, showError, retry]);

  if (state.kind === 'loading') {
    return (
      <Screen density="client" testID="week-screen">
        <Box row align="center" gap={3}>
          <ActivityIndicator color={theme.color.brand.primary} />
          <Text tone="secondary" accessibilityLiveRegion="polite">
            {t('week:loading')}
          </Text>
        </Box>
      </Screen>
    );
  }
  if (state.kind === 'failed') {
    return (
      <Screen density="client" testID="week-screen">
        <Box gap={3}>
          <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
            {t(`errors:${state.code}`)}
          </Text>
          <Button variant="secondary" label={t('week:retry')} onPress={retry} />
        </Box>
      </Screen>
    );
  }
  if (!state.hasDiet && !state.hasRoutine) {
    return (
      <Screen density="client" testID="week-screen">
        <Card testID="week-none">
          <Text variant="heading">{t('week:none.title')}</Text>
          <Text tone="secondary">{t('week:none.description')}</Text>
        </Card>
      </Screen>
    );
  }

  const { week, hasDiet } = state;
  return (
    <Screen density="client" testID="week-screen">
      <AdherenceCard adherence={week.adherence} />
      <Text variant="heading">{t('week:thisWeek')}</Text>
      {week.quota === null ? null : <QuotaLine {...week.quota} />}
      {week.days.map((day) => (
        <WeekDayCard key={day.date} day={day} hasDiet={hasDiet} />
      ))}
    </Screen>
  );
}
