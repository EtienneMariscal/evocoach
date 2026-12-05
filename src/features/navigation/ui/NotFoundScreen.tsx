import { useRouter } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import { Button, Screen, Text } from '@/ui/primitives';

/**
 * La pantalla de una ruta que no existe (`src/app/+not-found.tsx`). Sustituye a la de Expo Router, que está en inglés y escribe
 * la dirección completa, que puede llevar un código de invitación (una credencial), y el mapa de rutas. Aquí no se enseña la
 * dirección. El botón vuelve al ANCLA (`/`), que lleva a la pantalla de inicio de la zona de la persona o al acceso.
 */
export function NotFoundScreen() {
  const { t } = useTranslation(['navigation']);
  const router = useRouter();

  return (
    <Screen>
      <Text variant="title" accessibilityRole="header">
        {t('navigation:notFound.title')}
      </Text>
      <Text tone="secondary">{t('navigation:notFound.description')}</Text>
      <Button
        label={t('navigation:notFound.action')}
        onPress={() => {
          router.replace('/');
        }}
        fullWidth
      />
    </Screen>
  );
}
