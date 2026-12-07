import { screen } from '@testing-library/react-native';
import { HeaderShownContext } from 'expo-router/build/react-navigation/elements/Header/HeaderShownContext';
import { BottomTabBarHeightContext } from 'expo-router/build/react-navigation/bottom-tabs/utils/BottomTabBarHeightContext';

import { Screen, Text } from '..';
import { mockNativeSettings, renderThemed } from '../../test-utils';
import { edgesUnderChrome } from '../screen-edges';

beforeEach(() => {
  mockNativeSettings();
});

afterEach(() => {
  jest.restoreAllMocks();
});

/**
 * Los lados que `Screen` protege (los que el `SafeAreaView` nativo no deja en `off`), ordenados: aquí importa cuáles son, no
 * en qué orden se pidieron. El `SafeAreaView` de la librería entrega al nativo un registro con los cuatro lados.
 */
function requestedEdges(): string[] {
  const record: unknown = screen.getByTestId('screen').props.edges;
  if (typeof record !== 'object' || record === null) {
    throw new Error('El SafeAreaView no recibió los bordes');
  }
  return Object.entries(record)
    .filter(([, mode]) => mode !== 'off')
    .map(([edge]) => edge)
    .sort();
}

describe('edgesUnderChrome', () => {
  it('sin cabecera ni barra de pestañas, la pantalla se protege por los cuatro lados', () => {
    expect(edgesUnderChrome({ headerShown: false, tabBarShown: false })).toEqual([
      'top',
      'right',
      'bottom',
      'left',
    ]);
  });

  it('con cabecera, la barra de estado ya la cubre la cabecera: no se vuelve a sumar arriba', () => {
    expect(edgesUnderChrome({ headerShown: true, tabBarShown: false })).toEqual([
      'right',
      'bottom',
      'left',
    ]);
  });

  it('con barra de pestañas, la barra de navegación ya la cubre la barra: no se vuelve a sumar abajo', () => {
    expect(edgesUnderChrome({ headerShown: false, tabBarShown: true })).toEqual([
      'top',
      'right',
      'left',
    ]);
  });

  it('con las dos (una pestaña), solo quedan los lados', () => {
    expect(edgesUnderChrome({ headerShown: true, tabBarShown: true })).toEqual(['right', 'left']);
  });
});

describe('Screen y las barras que ya la rodean', () => {
  it('fuera de un navegador se protege por los cuatro lados', async () => {
    await renderThemed(
      <Screen testID="screen">
        <Text>Hola</Text>
      </Screen>,
    );

    expect(requestedEdges()).toEqual(['bottom', 'left', 'right', 'top']);
  });

  it('bajo una cabecera no suma el margen de arriba', async () => {
    await renderThemed(
      <HeaderShownContext.Provider value>
        <Screen testID="screen">
          <Text>Hola</Text>
        </Screen>
      </HeaderShownContext.Provider>,
    );

    expect(requestedEdges()).toEqual(['bottom', 'left', 'right']);
  });

  it('sobre una barra de pestañas no suma el margen de abajo', async () => {
    await renderThemed(
      <BottomTabBarHeightContext.Provider value={49}>
        <Screen testID="screen">
          <Text>Hola</Text>
        </Screen>
      </BottomTabBarHeightContext.Provider>,
    );

    expect(requestedEdges()).toEqual(['left', 'right', 'top']);
  });

  it('una pestaña (cabecera y barra) solo conserva los lados', async () => {
    await renderThemed(
      <HeaderShownContext.Provider value>
        <BottomTabBarHeightContext.Provider value={49}>
          <Screen testID="screen">
            <Text>Hola</Text>
          </Screen>
        </BottomTabBarHeightContext.Provider>
      </HeaderShownContext.Provider>,
    );

    expect(requestedEdges()).toEqual(['left', 'right']);
  });

  it('una barra de pestañas de altura 0 (arriba o sin medir) no cuenta como barra', async () => {
    await renderThemed(
      <BottomTabBarHeightContext.Provider value={0}>
        <Screen testID="screen">
          <Text>Hola</Text>
        </Screen>
      </BottomTabBarHeightContext.Provider>,
    );

    expect(requestedEdges()).toEqual(['bottom', 'left', 'right', 'top']);
  });

  it('los bordes que pide la pantalla mandan sobre lo que deduce', async () => {
    await renderThemed(
      <HeaderShownContext.Provider value>
        <Screen testID="screen" edges={['top']}>
          <Text>Hola</Text>
        </Screen>
      </HeaderShownContext.Provider>,
    );

    expect(requestedEdges()).toEqual(['top']);
  });
});
