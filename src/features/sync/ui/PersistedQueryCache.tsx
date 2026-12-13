import { useState, type ReactNode } from 'react';

import { useSessionUser } from '@/features/auth';

import { usePersistedQueryCache } from '../hooks/use-persisted-query-cache';
import { useSweepOrphanedLocalData } from '../hooks/use-sweep-orphaned-local-data';

/**
 * Pone la caché de consultas persistida (T6.7, ADR 0002) entre la sesión y la app. Si la app arranca CON una cuenta (el caso de un
 * arranque en frío, quizá sin red), no pinta las pantallas hasta haber restaurado lo guardado de esa cuenta: así «Hoy» y el resto
 * salen con lo último que se vio en vez de un fallo de red. Es SOLO el arranque: iniciar sesión después no desmonta nada (la caché
 * de una cuenta que acaba de entrar está vacía, no hay nada que esperar) y la navegación no se reinicia. Sin cuenta no espera nada.
 * Al arrancar también barre los ficheros de cuentas que ya no tienen sesión (T6.10), sin esperar a que acabe.
 *
 * Va dentro de `SessionGate` (cuando se monta ya se sabe si hay sesión) y del proveedor de consultas.
 */
export function PersistedQueryCache({ children }: { children: ReactNode }) {
  const userId = useSessionUser()?.id;
  const settledFor = usePersistedQueryCache();
  useSweepOrphanedLocalData();
  const [booting, setBooting] = useState(userId !== undefined);

  const open = !booting || userId === undefined || settledFor === userId;
  if (open && booting) {
    setBooting(false);
  }
  return open ? <>{children}</> : null;
}
