import { Link } from 'expo-router';

import { Screen, Text } from '@/ui/primitives';

// Pantalla provisional de M0. Se sustituye en T2.8 (navegacion por rol);
// los textos pasan a i18n en T2.3.
export default function Index() {
  return (
    <Screen scroll={false}>
      {/* eslint-disable-next-line i18next/no-literal-string -- placeholder hasta T2.3 */}
      <Text variant="title">evocoach</Text>
      {__DEV__ ? (
        <Link href="/dev/gallery">
          {/* eslint-disable-next-line i18next/no-literal-string -- enlace de desarrollo, solo con __DEV__ */}
          <Text tone="brand">Galería de componentes</Text>
        </Link>
      ) : null}
    </Screen>
  );
}
