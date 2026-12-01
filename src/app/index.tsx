import { Link } from 'expo-router';

import { useTranslation } from '@/core/i18n';
import { Screen, Text } from '@/ui/primitives';

// Pantalla provisional de M0. Se sustituye en T2.8 (navegacion por rol).
export default function Index() {
  const { t } = useTranslation();
  return (
    <Screen scroll={false}>
      <Text variant="title">{t('appName')}</Text>
      {__DEV__ ? (
        <Link href="/dev/gallery">
          {/* eslint-disable-next-line i18next/no-literal-string -- enlace de desarrollo, solo con __DEV__ */}
          <Text tone="brand">Galería de componentes</Text>
        </Link>
      ) : null}
    </Screen>
  );
}
