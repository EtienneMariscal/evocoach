import { PhotoCaptureScreen } from '@/features/photos';
import { HealthConsentGate } from '@/features/privacy';

// Sin el permiso de los datos de salud no se puede (T9.2): la ruta une el aviso con la pantalla (ADR 0082).
export default function NewPhotoRoute() {
  return (
    <HealthConsentGate>
      <PhotoCaptureScreen />
    </HealthConsentGate>
  );
}
