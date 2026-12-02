import { Redirect } from 'expo-router';
import { ActivityIndicator } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { useSignOut } from '@/features/auth';
import type { OnboardingErrorCode } from '@/features/onboarding';
import { Box, Button, Screen, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';

import { useAppAccess } from '../hooks/use-app-access';

function AccessLoading() {
  const { t } = useTranslation(['navigation']);
  const theme = useTheme();

  return (
    <Screen scroll={false}>
      <Box flex={1} align="center" justify="center" gap={4}>
        <ActivityIndicator size="large" color={theme.color.brand.primary} />
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {t('navigation:loading')}
        </Text>
      </Box>
    </Screen>
  );
}

/** Sin poder leer el perfil no se sabe a dónde mandar: se ofrece reintentar y, por si la cuenta es otra, cerrar la sesión. */
function AccessFailed({
  code,
  onRetry,
}: {
  code: OnboardingErrorCode | null;
  onRetry: () => void;
}) {
  const { t } = useTranslation(['navigation', 'errors']);
  const signOut = useSignOut();

  return (
    <Screen>
      <Text variant="title" accessibilityRole="header">
        {t('navigation:loadFailed.title')}
      </Text>
      {code === null ? null : (
        <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {t(`errors:${code}`)}
        </Text>
      )}
      <Button label={t('navigation:loadFailed.retry')} onPress={onRetry} fullWidth />
      <Button
        variant="ghost"
        label={t('navigation:loadFailed.signOut')}
        onPress={() => void signOut.run()}
        loading={signOut.pending}
      />
    </Screen>
  );
}

/**
 * La ruta `/`: es el ANCLA de la navegación. `AppNavigator` la deja siempre abierta, y a ella vuelve la app cuando una guarda
 * cierra la ruta en la que se estaba (al cerrar sesión, al completar el alta…) o cuando se abre un enlace a una zona ajena.
 * Mientras no se sabe la zona enseña la carga o el fallo; en cuanto se sabe, lleva a la pantalla de inicio de esa zona.
 * Límite conocido: un enlace en frío a una ruta interna (`/client/plan`) pierde su destino, porque llega con todas las zonas
 * cerradas. T3.2 (invitaciones) y T8.11 (notificaciones) guardarán el destino pendiente y lo reproducirán al saberse la zona.
 */
export function AccessAnchor() {
  const { access, errorCode, retry } = useAppAccess();

  switch (access) {
    case 'loading':
      return <AccessLoading />;
    case 'error':
      return <AccessFailed code={errorCode} onRetry={retry} />;
    case 'auth':
      return <Redirect href="/login" />;
    case 'onboarding':
      return <Redirect href="/role" />;
    case 'professional':
      return <Redirect href="/professional" />;
    case 'client':
      return <Redirect href="/client" />;
  }
}
