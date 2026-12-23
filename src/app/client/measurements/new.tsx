import { HealthConsentGate } from '@/features/privacy';
import { NewMeasurementScreen } from '@/features/tracking';

// Sin el permiso de los datos de salud no se puede (T9.2): la ruta une el aviso con la pantalla (ADR 0082).
export default function NewMeasurementRoute() {
  return (
    <HealthConsentGate>
      <NewMeasurementScreen />
    </HealthConsentGate>
  );
}
