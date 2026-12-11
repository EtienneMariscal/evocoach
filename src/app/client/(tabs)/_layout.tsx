import { ClientTabs } from '@/features/navigation';
import { SyncBadge } from '@/features/sync';

// La insignia de sincronización va en la cabecera de todas las pestañas del cliente (T6.9); al pulsarla abre «Pendiente de sincronizar».
const renderSyncBadge = () => <SyncBadge />;

export default function ClientTabsLayout() {
  return <ClientTabs headerRight={renderSyncBadge} />;
}
