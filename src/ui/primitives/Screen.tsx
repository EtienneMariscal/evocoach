import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';

import { createStyles } from '../theme';

export type ScreenProps = {
  children: ReactNode;
  /** Con scroll (por defecto) el contenido puede crecer más que la pantalla, también con la fuente al máximo. */
  scroll?: boolean;
  /** Márgenes de lo que rodea al contenido. Por defecto, todos. */
  edges?: readonly Edge[];
  /** Sin el espaciado interior (para listas o mapas a sangre). */
  padded?: boolean;
  testID?: string;
};

const useStyles = createStyles((theme) => ({
  safe: { flex: 1, backgroundColor: theme.color.bg.canvas },
  scrollContent: { flexGrow: 1 },
  content: {
    flexGrow: 1,
    width: '100%',
    maxWidth: theme.size.maxContentWidth,
    alignSelf: 'center',
  },
  padded: { padding: theme.space[4], gap: theme.space[4] },
}));

/**
 * Pantalla base: fondo de la pantalla, respeta las zonas seguras (muescas y barras), centra el contenido con un ancho
 * máximo en pantallas anchas y desplaza si hace falta. Ninguna pantalla fija alturas: con la fuente grande el contenido
 * crece y se desplaza.
 */
export function Screen({ children, scroll = true, edges, padded = true, testID }: ScreenProps) {
  const styles = useStyles();
  const body = <View style={[styles.content, padded ? styles.padded : undefined]}>{children}</View>;

  return (
    <SafeAreaView style={styles.safe} edges={edges} testID={testID}>
      {scroll ? (
        <ScrollView
          testID={testID === undefined ? undefined : `${testID}-scroll`}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          contentInsetAdjustmentBehavior="automatic"
        >
          {body}
        </ScrollView>
      ) : (
        body
      )}
    </SafeAreaView>
  );
}
