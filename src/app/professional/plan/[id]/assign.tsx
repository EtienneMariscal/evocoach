import { ClientPicker } from '@/features/clients';
import { AssignTemplateScreen } from '@/features/plans';

// `plans` no importa de `clients` (la ficha del cliente ya importa de `plans`: sería un ciclo), así que la ruta une el selector con
// la pantalla de asignar (ADR 0043).
export default function AssignTemplateRoute() {
  return <AssignTemplateScreen picker={ClientPicker} />;
}
