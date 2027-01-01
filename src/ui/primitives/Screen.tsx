import type { ReactNode } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';

import { createStyles, type Density } from '../theme';
import { edgesUnderChrome, useScreenChrome } from './screen-edges';

export type ScreenProps = {
  children: ReactNode;
  /** Con scroll (por defecto) el contenido puede crecer más que la pantalla, también con la fuente al máximo. */
  scroll?: boolean;
  /**
   * Lados de la zona segura que protege. Por defecto los que no cubre ya una cabecera de navegación (arriba) o una barra de
   * pestañas (abajo); sin ninguna de las dos, los cuatro.
   */
  edges?: readonly Edge[];
  /** Sin el espaciado interior (para listas o mapas a sangre). */
  padded?: boolean;
  /**
   * `client` (aireado, por defecto: acceso, alta y zona del cliente) o `pro` (denso: zona del profesional). Fija el margen
   * lateral y la separación entre bloques (diseño: cliente 20 y 16, profesional 16 y 12).
   */
  density?: Density;
  /** Lo que se queda fijo bajo el contenido (`ScreenFooter`), sin taparlo. */
  footer?: ReactNode;
  testID?: string;
};

const useStyles = createStyles((theme) => ({
  safe: { flex: 1, backgroundColor: theme.color.bg.canvas },
  scrollContent: { flexGrow: 1 },
  // Sin scroll, el contenido mide lo que queda libre: si creciera con lo que lleva dentro, el final de su lista quedaría bajo la barra del sistema.
  fixed: { flex: 1 },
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
 * Pantalla base: fondo de la pantalla, respeta las zonas seguras (muescas y barras) sin repetir las que ya cubre una cabecera
 * o una barra de pestañas (`screen-edges.ts`), centra el contenido con un ancho máximo en pantallas anchas y desplaza si hace falta. Ninguna pantalla fija alturas: con la fuente grande el contenido
 * crece y se desplaza.
 */
export function Screen({
  children,
  scroll = true,
  edges,
  padded = true,
  density = 'client',
  footer,
  testID,
}: ScreenProps) {
  const styles = useStyles();
  const chrome = useScreenChrome();
  const safeEdges = edges ?? edgesUnderChrome(chrome);
  const padding = density === 'pro' ? styles.paddedPro : styles.paddedClient;
  const body = (
    <View style={[styles.content, scroll ? undefined : styles.fixed, padded ? padding : undefined]}>
      {children}
    </View>
  );

  return (
    <SafeAreaView style={styles.safe} edges={safeEdges} testID={testID}>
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
      {footer}
    </SafeAreaView>
  );
}
