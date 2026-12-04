import { ExercisePicker } from '@/features/library';
import { AddExerciseScreen } from '@/features/plans';

// `plans` no importa de `library` (la Biblioteca ya importa de `plans`: sería un ciclo), así que la ruta une el selector con el
// constructor (ADR 0039, como ADR 0036 con los alimentos).
export default function AddExerciseRoute() {
  return <AddExerciseScreen picker={ExercisePicker} />;
}
