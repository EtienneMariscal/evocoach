import { useMemo, useState } from 'react';

import { mapSupabaseError, type AppErrorCode } from '@/core/errors';
import { isWaitingForNetwork } from '@/core/query';

import { filterClients, sortClients } from '../domain/client-list';
import { useClients } from './use-clients';

/**
 * La lista de clientes con su buscador, que comparten la pantalla de clientes y el selector de «Asignar plantilla» (T4.16): los de
 * vínculo activo por nombre, `visible` tras el filtro y `failure` con el código del error mientras no hay lista que enseñar (con la
 * lista ya cargada, un refresco fallido la deja y no es un fallo de esta pantalla).
 */
export function useClientList() {
  const clients = useClients();
  const [query, setQuery] = useState('');

  const sorted = useMemo(
    () => (clients.data === undefined ? null : sortClients(clients.data)),
    [clients.data],
  );
  const visible = useMemo(
    () => (sorted === null ? [] : filterClients(sorted, query)),
    [sorted, query],
  );

  const failure: AppErrorCode | null =
    sorted !== null
      ? null
      : clients.isError
        ? mapSupabaseError(clients.error).code
        : isWaitingForNetwork(clients)
          ? 'network'
          : null;

  return { clients, query, setQuery, sorted, visible, failure };
}

export type ClientList = ReturnType<typeof useClientList>;
