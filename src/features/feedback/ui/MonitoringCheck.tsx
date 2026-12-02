import { useState } from 'react';

import { readSentryDsn } from '@/core/config';
import { AppError } from '@/core/errors';
import { useTranslation } from '@/core/i18n';
import { logger } from '@/core/logging';
import { Button, Screen, Text } from '@/ui/primitives';

/** Un mensaje que PARECE datos de una persona: si algo lo dejara salir, se vería en Sentry. */
const PERSONAL_LOOKING_MESSAGE = 'Prueba de privacidad: Nombre Apellido nombre@ejemplo.com 72,5 kg';

/**
 * Comprobación de Sentry para desarrollo (T2.10; ruta `/dev/monitoring`, solo con `__DEV__`). Es la forma de cumplir el
 * criterio «un error de prueba aparece en Sentry sin datos personales»: cada botón manda un fallo y, en Sentry, el texto de
 * PERSONAL_LOOKING_MESSAGE tiene que salir como `[redacted]`. Para que llegue algo, el dev client necesita
 * `EXPO_PUBLIC_SENTRY_DSN` (de un proyecto UE de pruebas) y el módulo nativo (un build nuevo del cliente de desarrollo).
 */
export function MonitoringCheck() {
  const { t } = useTranslation(['feedback']);
  const [crash, setCrash] = useState(false);

  if (crash) {
    // Lo recoge el `ErrorBoundary` de la raíz, que lo registra como `ui.error_boundary`.
    throw new Error(PERSONAL_LOOKING_MESSAGE);
  }

  const enabled = readSentryDsn() !== undefined;

  return (
    <Screen>
      <Text variant="title" accessibilityRole="header">
        {t('feedback:monitoringCheck.title')}
      </Text>
      <Text tone="secondary">{t('feedback:monitoringCheck.description')}</Text>
      <Text accessibilityRole="alert">
        {enabled ? t('feedback:monitoringCheck.enabled') : t('feedback:monitoringCheck.disabled')}
      </Text>
      <Button
        label={t('feedback:monitoringCheck.sendAppError')}
        onPress={() => {
          logger.error(
            'dev.monitoring_check',
            new AppError('unknown', { source: 'unknown', name: 'DevCheck' }),
          );
        }}
        fullWidth
      />
      <Button
        label={t('feedback:monitoringCheck.sendRawError')}
        variant="secondary"
        onPress={() => {
          logger.error('dev.monitoring_check_raw', new Error(PERSONAL_LOOKING_MESSAGE));
        }}
        fullWidth
      />
      <Button
        label={t('feedback:monitoringCheck.crash')}
        variant="secondary"
        onPress={() => {
          setCrash(true);
        }}
        fullWidth
      />
    </Screen>
  );
}
