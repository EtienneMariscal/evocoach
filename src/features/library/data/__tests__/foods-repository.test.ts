import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import { FOOD_QUERY_MAX_LENGTH, FOOD_SEARCH_LIMIT } from '../../domain/food';
import { foodsRepository } from '../foods-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

const mockGetSupabase = jest.mocked(getSupabase);

type Reply = { data: unknown; error: { code?: string; message?: string; details?: string } | null };

let reply: Reply;
let rpc: jest.Mock;

const ROW = {
  id: 'food-1',
  name: 'Piña',
  brand: null,
  kcal_100g: 50,
  protein_100g: 0.5,
  carbs_100g: 13.1,
  fat_100g: 0.1,
  fiber_100g: 1.4,
  source: 'bedca',
  is_own: false,
};

beforeEach(() => {
  reply = { data: [ROW], error: null };
  rpc = jest.fn(() => Promise.resolve(reply));
  mockGetSupabase.mockReset().mockReturnValue({ rpc } as unknown as ReturnType<typeof getSupabase>);
});

const LEAKY_ERROR = {
  code: '23514',
  message: 'new row for relation "foods" violates check constraint (Mi receta secreta)',
  details: 'Failing row contains (Mi receta secreta)',
};

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Se esperaba un rechazo y la promesa se resolvió.');
}

describe('foodsRepository.search', () => {
  it('llama a la RPC con el texto y el tope por defecto', async () => {
    await foodsRepository.search('pina');

    expect(rpc).toHaveBeenCalledWith('search_foods', {
      p_query: 'pina',
      p_limit: FOOD_SEARCH_LIMIT,
    });
  });

  it('manda el texto normalizado: sin espacios de más y con el tope de la RPC', async () => {
    await foodsRepository.search('  pollo   pechuga ');
    await foodsRepository.search('x'.repeat(FOOD_QUERY_MAX_LENGTH + 30));

    expect(rpc).toHaveBeenNthCalledWith(1, 'search_foods', {
      p_query: 'pollo pechuga',
      p_limit: FOOD_SEARCH_LIMIT,
    });
    expect(rpc).toHaveBeenNthCalledWith(2, 'search_foods', {
      p_query: 'x'.repeat(FOOD_QUERY_MAX_LENGTH),
      p_limit: FOOD_SEARCH_LIMIT,
    });
  });

  it('respeta un tope distinto si se pide', async () => {
    await foodsRepository.search('', 10);

    expect(rpc).toHaveBeenCalledWith('search_foods', { p_query: '', p_limit: 10 });
  });

  it('devuelve los alimentos con los macros por 100 g y su origen', async () => {
    await expect(foodsRepository.search('pina')).resolves.toEqual([
      {
        id: 'food-1',
        name: 'Piña',
        brand: null,
        kcal: 50,
        proteinG: 0.5,
        carbsG: 13.1,
        fatG: 0.1,
        fiberG: 1.4,
        source: 'bedca',
        isOwn: false,
      },
    ]);
  });

  it('conserva la marca y distingue un alimento propio; sin fibra llega nula, no cero', async () => {
    reply = {
      data: [
        { ...ROW, id: 'own', brand: 'Marca', fiber_100g: null, source: 'custom', is_own: true },
      ],
      error: null,
    };

    await expect(foodsRepository.search('')).resolves.toMatchObject([
      { id: 'own', brand: 'Marca', fiberG: null, source: 'custom', isOwn: true },
    ]);
  });

  it('una marca vacía o de espacios es como no tenerla', async () => {
    reply = {
      data: [
        { ...ROW, brand: '' },
        { ...ROW, id: 'b', brand: '  ' },
      ],
      error: null,
    };

    const result = await foodsRepository.search('');

    expect(result.map((f) => f.brand)).toEqual([null, null]);
  });

  it('sin resultados devuelve una lista vacía', async () => {
    reply = { data: [], error: null };

    await expect(foodsRepository.search('zzz')).resolves.toEqual([]);
  });

  it('una fila con una forma inesperada es un AppError «unknown», no una lista a medias', async () => {
    reply = { data: [ROW, { id: 'solo-el-id' }], error: null };

    const error = await rejection(foodsRepository.search('pina'));

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'unknown' });
  });

  it('un origen que no es del catálogo cerrado también es un AppError «unknown»', async () => {
    reply = { data: [{ ...ROW, source: 'otro' }], error: null };

    await expect(rejection(foodsRepository.search('pina'))).resolves.toMatchObject({
      code: 'unknown',
    });
  });

  it('una respuesta que no es una lista es un AppError «unknown»', async () => {
    reply = { data: null, error: null };

    await expect(rejection(foodsRepository.search('pina'))).resolves.toMatchObject({
      code: 'unknown',
    });
  });

  it('un fallo del servidor es un AppError con el código del catálogo y sin su mensaje', async () => {
    reply = { data: null, error: LEAKY_ERROR };

    const error = await rejection(foodsRepository.search('pina'));

    expect(error).toBeInstanceOf(AppError);
    expect(JSON.stringify(error)).not.toContain('secreta');
    expect((error as AppError).message).not.toContain('secreta');
  });

  it('sin red es un AppError «network»', async () => {
    rpc.mockRejectedValueOnce(new TypeError('Network request failed'));

    await expect(rejection(foodsRepository.search('pina'))).resolves.toMatchObject({
      code: 'network',
    });
  });
});
