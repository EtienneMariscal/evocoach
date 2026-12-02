import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';

import { createStyles, type Density } from '../theme';

export type ScreenProps = {
  children: ReactNode;
  /** Con scroll (por defecto) el contenido puede crecer más que la pantalla, también con la fuente al máximo. */
  scroll?: boolean;
  /** Márgenes de lo que rodea al contenido. Por defecto, todos. */
  edges?: readonly Edge[];
  /** Sin el espaciado interior (para listas o mapas a sangre). */
  padded?: boolean;
  /**
   * `client` (aireado, por defecto: acceso, alta y zona del cliente) o `pro` (denso: zona del profesional). Fija el margen
   * lateral y la separación entre bloques (diseño: cliente 20 y 16, profesional 16 y 12).
   */
  density?: Density;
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
  paddedClient: { padding: theme.density.client.margin, gap: theme.density.client.cardGap },
  paddedPro: { padding: theme.density.pro.margin, gap: theme.density.pro.cardGap },
}));

/**
 * Pantalla base: fondo de la pantalla, respeta las zonas seguras (muescas y barras), centra el contenido con un ancho
 * máximo en pantallas anchas y desplaza si hace falta. Ninguna pantalla fija alturas: con la fuente grande el contenido
 * crece y se desplaza.
 */
export function Screen({
  children,
  scroll = true,
  edges,
  padded = true,
  density = 'client',
  testID,
}: ScreenProps) {
  const styles = useStyles();
  const padding = density === 'pro' ? styles.paddedPro : styles.paddedClient;
  const body = <View style={[styles.content, padded ? padding : undefined]}>{children}</View>;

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
