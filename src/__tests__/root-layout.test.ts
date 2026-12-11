/// <reference types="node" />
import fs from 'node:fs';
import path from 'node:path';

/**
 * Nada de las pruebas monta el `_layout.tsx` raíz de verdad (`renderApp` pone el suyo), así que el ORDEN de sus proveedores, de
 * lo que depende que «Hoy» abra sin red (T6.7), se vigila leyendo el fichero:
 *   QueryClientProvider > SessionGate > PersistedQueryCache > AppNavigator
 * - Dentro de `SessionGate`: la caché se restaura con la cuenta ya conocida (sin ella no hay base que abrir).
 * - Alrededor de `AppNavigator`: ninguna zona pinta antes de que se restaure (si no, «Hoy» saldría en «cargando» o vacío).
 */
const LAYOUT = fs.readFileSync(path.resolve(__dirname, '../app/_layout.tsx'), 'utf8');

function indexOfOnce(fragment: string): number {
  const first = LAYOUT.indexOf(fragment);
  expect(first).toBeGreaterThanOrEqual(0);
  expect(LAYOUT.indexOf(fragment, first + 1)).toBe(-1);
  return first;
}

describe('_layout.tsx raíz (caché de consultas, T6.7)', () => {
  it('importa PersistedQueryCache del índice de la feature sync', () => {
    expect(LAYOUT).toMatch(/import \{ PersistedQueryCache \} from '@\/features\/sync';/u);
  });

  it('la caché se restaura dentro de SessionGate y antes de pintar AppNavigator', () => {
    const provider = indexOfOnce('<QueryClientProvider');
    const gateOpen = indexOfOnce('<SessionGate');
    const cacheOpen = indexOfOnce('<PersistedQueryCache>');
    const navigator = indexOfOnce('<AppNavigator />');
    const cacheClose = indexOfOnce('</PersistedQueryCache>');
    const gateClose = indexOfOnce('</SessionGate>');

    expect(provider).toBeLessThan(gateOpen);
    expect(gateOpen).toBeLessThan(cacheOpen);
    expect(cacheOpen).toBeLessThan(navigator);
    expect(navigator).toBeLessThan(cacheClose);
    expect(cacheClose).toBeLessThan(gateClose);
  });
});
