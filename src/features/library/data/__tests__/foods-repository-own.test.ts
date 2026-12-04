import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import type { FoodInput } from '../../domain/food-form';
import { foodsRepository } from '../foods-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

const mockGetSupabase = jest.mocked(getSupabase);

type Reply = { data: unknown; error: { code?: string; message?: string; details?: string } | null };

let reply: Reply;
let from: jest.Mock;
let select: jest.Mock;
let eq: jest.Mock;
let maybeSingle: jest.Mock;
let single: jest.Mock;
let insert: jest.Mock;
let update: jest.Mock;

const COLUMNS =
  'id, owner_id, name, brand, kcal_100g, protein_100g, carbs_100g, fat_100g, fiber_100g, source';

const ROW = {
  id: 'food-1',
  owner_id: 'pro-1',
  name: 'Mi tortilla',
  brand: null,
  kcal_100g: 72.5,
  protein_100g: 4.3,
  carbs_100g: 5,
  fat_100g: 3.25,
  fiber_100g: null,
  source: 'custom',
};

const INPUT: FoodInput = {
  name: 'Mi tortilla',
  brand: null,
  kcal: 72.5,
  proteinG: 4.3,
  carbsG: 5,
  fatG: 3.25,
  fiberG: null,
};

const COLUMNS_OF_INPUT = {
  name: 'Mi tortilla',
  brand: null,
  kcal_100g: 72.5,
  protein_100g: 4.3,
  carbs_100g: 5,
  fat_100g: 3.25,
  fiber_100g: null,
};

beforeEach(() => {
  reply = { data: ROW, error: null };
  maybeSingle = jest.fn(() => Promise.resolve(reply));
  single = jest.fn(() => Promise.resolve(reply));
  // `select` devuelve una cadena que sirve a la lectura (`.eq().maybeSingle()`) y a la escritura (`.single()`).
  eq = jest.fn(() => ({ maybeSingle, select, single }));
  select = jest.fn(() => ({ eq, single }));
  insert = jest.fn(() => ({ select }));
  update = jest.fn(() => ({ eq }));
  from = jest.fn(() => ({ select, insert, update }));
  mockGetSupabase
    .mockReset()
    .mockReturnValue({ from } as unknown as ReturnType<typeof getSupabase>);
});

const LEAKY_ERROR = {
  code: '23514',
  message: 'new row for relation "foods" violates check constraint (Mi tortilla secreta)',
  details: 'Failing row contains (Mi tortilla secreta)',
};

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Se esperaba un rechazo y la promesa se resolvió.');
}

describe('foodsRepository.get', () => {
  it('lee un alimento por su id', async () => {
    await foodsRepository.get('food-1');

    expect(from).toHaveBeenCalledWith('foods');
    expect(select).toHaveBeenCalledWith(COLUMNS);
    expect(eq).toHaveBeenCalledWith('id', 'food-1');
  });

  it('lo devuelve con los macros por 100 g, y es propio si tiene dueño', async () => {
    await expect(foodsRepository.get('food-1')).resolves.toEqual({
      id: 'food-1',
      name: 'Mi tortilla',
      brand: null,
      kcal: 72.5,
      proteinG: 4.3,
      carbsG: 5,
      fatG: 3.25,
      fiberG: null,
      source: 'custom',
      isOwn: true,
    });
  });

  it('uno del catálogo (sin dueño) no es propio', async () => {
    reply = { data: { ...ROW, owner_id: null, source: 'bedca' }, error: null };

    await expect(foodsRepository.get('food-1')).resolves.toMatchObject({
      isOwn: false,
      source: 'bedca',
    });
  });

  it('si no existe o no se ve, devuelve null', async () => {
    reply = { data: null, error: null };

    await expect(foodsRepository.get('nada')).resolves.toBeNull();
  });

  it('una forma inesperada es un AppError «unknown»', async () => {
    reply = { data: { id: 'solo-el-id' }, error: null };

    await expect(rejection(foodsRepository.get('food-1'))).resolves.toMatchObject({
      code: 'unknown',
    });
  });

  it('un fallo es un AppError con el código del catálogo y sin su mensaje', async () => {
    reply = { data: null, error: LEAKY_ERROR };

    const error = await rejection(foodsRepository.get('food-1'));

    expect(error).toBeInstanceOf(AppError);
    expect(JSON.stringify(error)).not.toContain('secreta');
  });
});

describe('foodsRepository.create', () => {
  it('inserta un alimento con el dueño y sin `source` (es propio por defecto) y devuelve la fila', async () => {
    const food = await foodsRepository.create('pro-1', INPUT);

    expect(from).toHaveBeenCalledWith('foods');
    expect(insert).toHaveBeenCalledWith({ owner_id: 'pro-1', ...COLUMNS_OF_INPUT });
    expect(insert.mock.calls[0]?.[0]).not.toHaveProperty('source');
    expect(select).toHaveBeenCalledWith(COLUMNS);
    expect(food).toMatchObject({ id: 'food-1', name: 'Mi tortilla', isOwn: true });
  });

  it('manda la marca y la fibra cuando las hay', async () => {
    await foodsRepository.create('pro-1', { ...INPUT, brand: 'Danone', fiberG: 0 });

    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({ brand: 'Danone', fiber_100g: 0 }),
    );
  });

  it('un rechazo de la base (CHECK) es un AppError «validation» sin su mensaje', async () => {
    reply = { data: null, error: LEAKY_ERROR };

    const error = await rejection(foodsRepository.create('pro-1', INPUT));

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'validation' });
    expect(JSON.stringify(error)).not.toContain('secreta');
  });

  it('sin red es un AppError «network»', async () => {
    single.mockRejectedValueOnce(new TypeError('Network request failed'));

    await expect(rejection(foodsRepository.create('pro-1', INPUT))).resolves.toMatchObject({
      code: 'network',
    });
  });
});

describe('foodsRepository.update', () => {
  it('actualiza solo las columnas del formulario, por id, y devuelve la fila', async () => {
    const food = await foodsRepository.update('food-1', INPUT);

    expect(update).toHaveBeenCalledWith(COLUMNS_OF_INPUT);
    expect(update.mock.calls[0]?.[0]).not.toHaveProperty('owner_id');
    expect(update.mock.calls[0]?.[0]).not.toHaveProperty('source');
    expect(eq).toHaveBeenCalledWith('id', 'food-1');
    expect(select).toHaveBeenCalledWith(COLUMNS);
    expect(food).toMatchObject({ id: 'food-1', isOwn: true });
  });

  it('si no es suyo (o no existe) la base no toca ninguna fila y es «not_found»', async () => {
    reply = { data: null, error: { code: 'PGRST116', message: 'The result contains 0 rows' } };

    await expect(rejection(foodsRepository.update('ajeno', INPUT))).resolves.toMatchObject({
      code: 'not_found',
    });
  });

  it('un rechazo de la base (CHECK) es un AppError «validation»', async () => {
    reply = { data: null, error: LEAKY_ERROR };

    await expect(rejection(foodsRepository.update('food-1', INPUT))).resolves.toMatchObject({
      code: 'validation',
    });
  });
});
