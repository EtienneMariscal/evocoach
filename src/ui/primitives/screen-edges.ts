import { BottomTabBarHeightContext } from 'expo-router/build/react-navigation/bottom-tabs/utils/BottomTabBarHeightContext';
import { HeaderShownContext } from 'expo-router/build/react-navigation/elements/Header/HeaderShownContext';
import { useContext } from 'react';
import type { Edge } from 'react-native-safe-area-context';

/** Lo que ya rodea a una pantalla y cubre por sí mismo una zona segura. */
export type ScreenChrome = {
  /** Hay una cabecera de navegación por encima (la suya o la de un navegador padre): ella cubre la barra de estado. */
  headerShown: boolean;
  /** Hay una barra de pestañas por debajo: ella cubre la barra de navegación del sistema. */
  tabBarShown: boolean;
};

/**
 * Los lados de la zona segura que `Screen` aún tiene que proteger. Una pantalla bajo una cabecera no debe volver a sumar la
 * barra de estado, ni una sobre la barra de pestañas la de navegación: el `SafeAreaView` nativo (react-native-safe-area-context
 * 5.11) calcula los márgenes con la ventana entera y no con el sitio que ocupa la pantalla, así que en un Android real
 * sobraban 90 px bajo la cabecera y había una franja muerta de 130 px sobre la barra de pestañas.
 */
export function edgesUnderChrome({ headerShown, tabBarShown }: ScreenChrome): Edge[] {
  const edges: Edge[] = [];
  if (!headerShown) {
    edges.push('top');
  }
  edges.push('right');
  if (!tabBarShown) {
    edges.push('bottom');
  }
  edges.push('left');
  return edges;
}

/**
 * Qué cabecera y qué barra de pestañas hay alrededor de esta pantalla, leído de los mismos contextos que usa react-navigation
 * para colocar su contenido. Expo Router 58 lleva react-navigation incrustado y no los exporta, por eso se importan de su
 * `build`: si una versión nueva los moviera, el import fallaría al arrancar y `screen-safe-area.test.tsx` (la app real) también.
 */
export function useScreenChrome(): ScreenChrome {
  const headerShown = useContext(HeaderShownContext);
  const tabBarHeight = useContext(BottomTabBarHeightContext);
  // Una barra de pestañas arriba (o sin medir) da altura 0 y no cubre la zona de abajo.
  return { headerShown, tabBarShown: tabBarHeight !== undefined && tabBarHeight > 0 };
}
