import type { UseQueryResult } from '@tanstack/react-query';

import { searchResult } from '../search-result';

/** Una búsqueda en el estado que se pida: solo cuentan los campos que mira `searchResult`. */
const search = (
  overrides: Partial<UseQueryResult<readonly string[]>>,
): UseQueryResult<readonly string[]> =>
  ({
    data: ['Anís'],
    isPlaceholderData: false,
    fetchStatus: 'idle',
    ...overrides,
  }) as UseQueryResult<readonly string[]>;

describe('searchResult: la lista anterior solo se enseña mientras la nueva puede llegar', () => {
  it('una búsqueda respondida pasa tal cual', () => {
    const query = search({});
    expect(searchResult(query)).toBe(query);
  });

  it('mientras llega la nueva, sigue la anterior', () => {
    const query = search({ isPlaceholderData: true, fetchStatus: 'fetching' });
    expect(searchResult(query)).toBe(query);
  });

  it('si la nueva se queda en pausa sin red, no hay datos: la pantalla dice que no hay conexión', () => {
    const query = search({ isPlaceholderData: true, fetchStatus: 'paused' });
    expect(searchResult(query)).toEqual({ ...query, data: undefined });
  });

  it('en pausa pero con la respuesta de ESA búsqueda, se queda (los datos son suyos)', () => {
    const query = search({ fetchStatus: 'paused' });
    expect(searchResult(query)).toBe(query);
  });

  it('sin nada que enseñar no cambia nada', () => {
    const query = search({ data: undefined, fetchStatus: 'paused' });
    expect(searchResult(query)).toBe(query);
  });
});
