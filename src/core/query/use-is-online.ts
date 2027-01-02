import { onlineManager } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';

const subscribe = (listener: () => void) => onlineManager.subscribe(listener);
const isOnline = () => onlineManager.isOnline();

/** Si el móvil tiene red, según lo mismo que usan las consultas (`startOnlineManager`). Se actualiza solo. */
export function useIsOnline(): boolean {
  return useSyncExternalStore(subscribe, isOnline);
}
