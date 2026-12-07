import type { UseQueryResult } from '@tanstack/react-query';

import { mapSupabaseError, type AppErrorCode } from '@/core/errors';
import { isWaitingForNetwork } from '@/core/query';

/**
 * Por qué una consulta SIN datos no los tiene: el código de su error, `network` si espera a que vuelva la red (ADR 0023: eso es
 * un error con «Reintentar», nunca «cargando») o `null` si aún está leyendo. Con datos (aunque viejos) no hay fallo que enseñar.
 */
export function queryFailureCode(query: UseQueryResult): AppErrorCode | null {
  if (query.data !== undefined) {
    return null;
  }
  if (query.isError) {
    return mapSupabaseError(query.error).code;
  }
  return isWaitingForNetwork(query) ? 'network' : null;
}
