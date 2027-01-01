import { summarizeWeight } from '../domain/weight';
import { useRefreshWeightOnFocus, useWeightHistory } from '../hooks/use-weight';
import { useWeightChangeText } from './use-weight-change-text';
import { WeightGlance } from './WeightGlance';

/**
 * El último peso en «Hoy» (ADR 0105), con lo que cambió y su línea. La une la ruta. Quien no ha registrado ninguno no ve la tarjeta:
 * pesarse no es algo que la pantalla de cada día deba pedir (R11). Sin leer todavía, o si no se ha podido, tampoco ocupa sitio.
 */
export function WeightSummaryCard() {
  const { data: entries } = useWeightHistory();
  useRefreshWeightOnFocus();
  const changeText = useWeightChangeText();
  if (entries === undefined) {
    return null;
  }
  const summary = summarizeWeight(entries);
  if (summary.latest === null) {
    return null;
  }
  return (
    <WeightGlance
      entries={entries}
      latest={summary.latest}
      change={changeText(summary)}
      testID="weight-summary"
    />
  );
}
