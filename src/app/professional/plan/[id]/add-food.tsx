import { FoodPicker } from '@/features/library';
import { AddFoodScreen } from '@/features/plans';

// `plans` no importa de `library` (la Biblioteca ya importa de `plans`: sería un ciclo), así que la ruta une el selector con el
// constructor (ADR 0036).
export default function AddFoodRoute() {
  return <AddFoodScreen picker={FoodPicker} />;
}
