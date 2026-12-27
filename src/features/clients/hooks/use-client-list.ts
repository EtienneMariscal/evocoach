import { useMemo, useState } from 'react';

import { useRefreshErrorToast } from '@/features/feedback';

import { filterClients, sortClients } from '../domain/client-list';
import { useClients } from './use-clients';

/**
 * La lista de clientes con su buscador, que comparten la pantalla de clientes y el selector de «Asignar plantilla» (T4.16): los de
 * vínculo activo por nombre y `visible` tras el filtro. `sorted` es `null` mientras no hay lista que enseñar; con ella ya cargada, un
 * refresco que falla la deja y avisa.
 */
export function useClientList() {
  const clients = useClients();
  useRefreshErrorToast(clients);
  const [query, setQuery] = useState('');

  const sorted = useMemo(
    () => (clients.data === undefined ? null : sortClients(clients.data)),
    [clients.data],
  );
  const visible = useMemo(
    () => (sorted === null ? [] : filterClients(sorted, query)),
    [sorted, query],
  );

  return { clients, query, setQuery, sorted, visible };
}

export type ClientList = ReturnType<typeof useClientList>;
