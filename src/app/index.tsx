import { Link } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import { useSignOut } from '@/features/auth';
import { OnboardingGate } from '@/features/onboarding';
import { Button, Screen, Text } from '@/ui/primitives';

function Home() {
  const { t } = useTranslation(['common', 'auth']);
  const signOut = useSignOut();

  return (
    <Screen scroll={false}>
      <Text variant="title">{t('common:appName')}</Text>
      <Button
        variant="secondary"
        label={t('auth:home.signOut')}
        onPress={() => void signOut.run()}
        loading={signOut.pending}
      />
      {__DEV__ ? (
        <Link href="/dev/gallery">
          {/* eslint-disable-next-line i18next/no-literal-string -- enlace de desarrollo, solo con __DEV__ */}
          <Text tone="brand">Galería de componentes</Text>
        </Link>
      ) : null}
    </Screen>
  );
}

// Pantalla provisional de M0/M2: sin sesión va al acceso y sin el alta completa, a ella (`OnboardingGate`). Se sustituye en
// T2.8 (navegación por rol); el cierre de sesión, en T2.12 (ajustes).
export default function Index() {
  return (
    <OnboardingGate mode="app">
      <Home />
    </OnboardingGate>
  );
}
