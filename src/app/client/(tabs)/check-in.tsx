import { CheckinScreen } from '@/features/checkins';
import { useCheckinWaiting } from '@/features/sync';

// La ruta une las dos: `sync` ya importa de `checkins`, así que `checkins` no puede preguntarle a la cola.
export default function CheckinRoute() {
  return <CheckinScreen waiting={useCheckinWaiting()} />;
}
