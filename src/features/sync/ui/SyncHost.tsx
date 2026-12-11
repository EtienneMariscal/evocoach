import { useSnapshotPrefetch } from '../hooks/use-snapshot-prefetch';
import { useSyncSession } from '../hooks/use-sync-session';

/**
 * Mantiene en marcha la sincronización de las escrituras del cliente (T6.6, ADR 0002) y deja lista la caché para abrir sin red (el
 * prefetch del snapshot, T6.8) mientras la zona del cliente está abierta. No pinta nada. Va en el `_layout` de la zona del cliente:
 * el profesional edita siempre con conexión y no tiene cola.
 */
export function SyncHost(): null {
  useSyncSession();
  useSnapshotPrefetch();
  return null;
}
