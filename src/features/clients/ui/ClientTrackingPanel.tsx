import { useLogClientAccess } from '@/features/access';
import { ClientWeightSection, ClientMeasurementsSection } from '@/features/tracking';
import { ClientWorkoutsSection } from '@/features/workouts';
import { Box } from '@/ui/primitives';

import { ClientPhotosCard } from './ClientPhotosCard';

/**
 * La pestaña «Seguimiento» de la ficha del cliente (T5.10, ADR 0057), SOLO LECTURA: lo que el cliente registra, para el profesional
 * que lo lleva: su peso con la gráfica, sus medidas por tipo y sus entrenos terminados, más la entrada a sus fotos (T7.5: la lista no se lee hasta abrirla). Cada sección lee y falla por su cuenta (una
 * lectura que no llega no esconde las otras) y la RLS solo deja leer con vínculo activo: la ficha ya no se abre sin él. Abrirla queda anotado a la vista del cliente (T9.7).
 */
export function ClientTrackingPanel({ clientId }: { clientId: string }) {
  useLogClientAccess({ action: 'view_measurements', clientId });
  return (
    <Box gap={3} testID="client-panel-tracking">
      <ClientWeightSection clientId={clientId} />
      <ClientMeasurementsSection clientId={clientId} />
      <ClientWorkoutsSection clientId={clientId} />
      <ClientPhotosCard clientId={clientId} />
    </Box>
  );
}
