import { useTranslation } from '@/core/i18n';
import { Box, Button, Card, Text } from '@/ui/primitives';
import type { Density } from '@/ui/theme';

import { usePushSettings } from '../hooks/use-push-settings';

/**
 * Los avisos de este dispositivo, en los ajustes de las dos zonas (T8.5, ADR 0074): el permiso se pide AQUÍ, cuando la persona pulsa «Activar
 * avisos» y ya ha leído para qué sirve, no al abrir la app. Si el sistema ya no deja preguntar, manda a los ajustes del móvil. El estado
 * nunca va solo por color: cada uno tiene su frase.
 */
export function NotificationsCard({ density }: { density: Density }) {
  const { t } = useTranslation(['notifications']);
  const { view, busy, enable, openSettings } = usePushSettings();

  if (view === 'unavailable') {
    return null;
  }

  return (
    <Card density={density} testID="notifications-card">
      <Text variant="heading" accessibilityRole="header">
        {t('notifications:title')}
      </Text>
      {view === 'loading' ? (
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {t('notifications:loading')}
        </Text>
      ) : null}
      {view === 'ask' ? (
        <Box gap={3}>
          <Text tone="secondary">{t('notifications:ask.description')}</Text>
          <Button
            testID="notifications-enable"
            label={t('notifications:ask.enable')}
            loading={busy}
            onPress={() => {
              void enable();
            }}
          />
        </Box>
      ) : null}
      {view === 'settings' ? (
        <Box gap={3}>
          <Text tone="secondary">{t('notifications:settings.description')}</Text>
          <Button
            testID="notifications-open-settings"
            variant="secondary"
            label={t('notifications:settings.open')}
            onPress={openSettings}
          />
        </Box>
      ) : null}
      {view === 'activating' ? (
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {t('notifications:activating')}
        </Text>
      ) : null}
      {view === 'on' ? (
        <Text accessibilityLiveRegion="polite" testID="notifications-on">
          {t('notifications:on')}
        </Text>
      ) : null}
      {view === 'failed' ? (
        <Box gap={3}>
          <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
            {t('notifications:failed.description')}
          </Text>
          <Button
            testID="notifications-retry"
            variant="secondary"
            label={t('notifications:failed.retry')}
            loading={busy}
            onPress={() => {
              void enable();
            }}
          />
        </Box>
      ) : null}
    </Card>
  );
}
