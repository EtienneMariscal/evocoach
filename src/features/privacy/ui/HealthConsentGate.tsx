import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';

import { useTranslation } from '@/core/i18n';
import { Button, Card, Screen, StackHeader, Text } from '@/ui/primitives';

import { isHealthConsentWithdrawn } from '../domain/consent-status';
import { useConsents } from '../hooks/use-consents';

/**
 * Envuelve las pantallas del cliente que no pueden funcionar sin el permiso de los datos de salud (peso, medidas, fotos y el canje de un
 * código): si lo ha retirado, dice por qué y lleva a los permisos, en vez de dejar rellenar algo que la base va a rechazar. La une cada RUTA:
 * las features que la necesitan no importan `privacy` (`privacy` importa de ellas y sería un ciclo).
 *
 * Es una ayuda, no la guarda: quien manda es la base (migración 035). Por eso, mientras no se sabe (cargando o sin red) se enseña la pantalla.
 */
export function HealthConsentGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation(['privacy']);
  const router = useRouter();
  const consents = useConsents();
  if (consents.data === undefined || !isHealthConsentWithdrawn(consents.data)) {
    return children;
  }
  return (
    <>
      <StackHeader title={t('privacy:withdrawn.title')} />
      <Screen>
        <Card testID="health-consent-withdrawn">
          <Text variant="heading" accessibilityRole="header">
            {t('privacy:withdrawn.heading')}
          </Text>
          <Text>{t('privacy:withdrawn.body')}</Text>
          <Button
            testID="health-consent-review"
            label={t('privacy:withdrawn.action')}
            onPress={() => {
              router.push('/client/privacy');
            }}
            fullWidth
          />
        </Card>
      </Screen>
    </>
  );
}
