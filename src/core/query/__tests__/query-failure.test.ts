import type { UseQueryResult } from '@tanstack/react-query';

import { AppError } from '@/core/errors';

import { queryFailureCode } from '../query-failure';

/** Solo lo que mira `queryFailureCode`; el resto de la consulta no importa. */
function query(parts: {
  data?: unknown;
  isError?: boolean;
  error?: unknown;
  fetchStatus?: 'fetching' | 'paused' | 'idle';
}): UseQueryResult {
  return {
    data: undefined,
    isError: false,
    error: null,
    fetchStatus: 'fetching',
    ...parts,
  } as UseQueryResult;
}

describe('queryFailureCode', () => {
  it('no hay fallo mientras la consulta aún está leyendo', () => {
    expect(queryFailureCode(query({}))).toBeNull();
  });

  it('da el código del error de una consulta que falló sin datos', () => {
    expect(queryFailureCode(query({ isError: true, error: new AppError('forbidden') }))).toBe(
      'forbidden',
    );
  });

  it('una consulta en pausa sin datos espera a la red: es un error de red, no «cargando»', () => {
    expect(queryFailureCode(query({ fetchStatus: 'paused' }))).toBe('network');
  });

  it('con datos, aunque viejos, no hay fallo que enseñar (ni con el último refresco fallido ni en pausa)', () => {
    const error = new AppError('forbidden');
    expect(queryFailureCode(query({ data: [], isError: true, error }))).toBeNull();
    expect(queryFailureCode(query({ data: [], fetchStatus: 'paused' }))).toBeNull();
  });
});
