import { Link, Redirect } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import { useSessionStatus, useSignOut } from '@/features/auth';
import { Button, Screen, Text } from '@/ui/primitives';

// Pantalla provisional de M0/M2. Se sustituye en T2.8 (navegacion por rol); el cierre de sesion, en T2.12 (ajustes).
export default function Index() {
  const { t } = useTranslation(['common', 'auth']);
  const status = useSessionStatus();
  const signOut = useSignOut();

  if (status !== 'signed-in') {
    return <Redirect href="/login" />;
  }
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
