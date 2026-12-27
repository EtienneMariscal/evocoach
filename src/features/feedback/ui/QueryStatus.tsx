import type { UseQueryResult } from '@tanstack/react-query';

import { queryFailureCode, useRetryRead } from '@/core/query';

import { ReadStatus, type ReadStatusTexts } from './ReadStatus';

type Props = ReadStatusTexts & {
  /** La consulta, que aún NO tiene datos (quien llama ya miró `data === undefined`). */
  query: UseQueryResult;
};

/**
 * Lo que se enseña de una consulta SIN datos: el fallo con el texto de su código y «Reintentar» (también «sin red», ADR 0023: la
 * consulta en pausa se reanuda sola al volver la conexión) o «cargando». Nunca un «no hay nada» antes de saber si lo hay.
 */
export function QueryStatus({ query, ...texts }: Props) {
  const retry = useRetryRead();
  return (
    <ReadStatus
      failure={queryFailureCode(query)}
      onRetry={() => {
        void retry(query.refetch);
      }}
      {...texts}
    />
  );
}
