import { Screen } from '@/ui/primitives';

import { WeightPanel } from './WeightPanel';

/**
 * La pestaña «Progreso» del cliente (T5.6). Por ahora es el peso; las medidas y las fotos (T5.7, T7.x) se suman como pestañas de
 * esta pantalla (T5.8). La lista del peso es una `FlashList` y por eso la pantalla no desplaza por su cuenta: un `ScrollView`
 * alrededor la desvirtualizaría.
 */
export function ProgressScreen() {
  return (
    <Screen scroll={false} padded={false}>
      <WeightPanel />
    </Screen>
  );
}
