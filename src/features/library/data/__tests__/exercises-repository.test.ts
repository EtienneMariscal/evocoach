import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import { EXERCISE_SEARCH_LIMIT } from '../../domain/exercise';
import type { ExerciseInput } from '../../domain/exercise-form';
import { FOOD_QUERY_MAX_LENGTH } from '../../domain/food';
import { exercisesRepository } from '../exercises-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

const mockGetSupabase = jest.mocked(getSupabase);

type Reply = { data: unknown; error: { code?: string; message?: string; details?: string } | null };

let reply: Reply;
let rpc: jest.Mock;
let from: jest.Mock;
let select: jest.Mock;
let eq: jest.Mock;
let maybeSingle: jest.Mock;
let single: jest.Mock;
let insert: jest.Mock;
let update: jest.Mock;

const COLUMNS = 'id, owner_id, name, muscle_group, equipment, instructions, video_url, source';

const SEARCH_ROW = {
  id: 'ex-1',
  name: 'Press banca',
  muscle_group: 'Pecho',
  equipment: 'Barra',
  instructions: null,
  video_url: null,
  source: 'seed',
  is_own: false,
};

const TABLE_ROW = {
  id: 'ex-1',
  owner_id: 'pro-1',
  name: 'Mi remo',
  muscle_group: 'Espalda',
  equipment: null,
  instructions: 'Espalda recta.',
  video_url: 'https://example.com/remo',
  source: 'custom',
};

const INPUT: ExerciseInput = {
  name: 'Mi remo',
  muscleGroup: 'Espalda',
  equipment: null,
  instructions: 'Espalda recta.',
  videoUrl: 'https://example.com/remo',
};

const COLUMNS_OF_INPUT = {
  name: 'Mi remo',
  muscle_group: 'Espalda',
  equipment: null,
  instructions: 'Espalda recta.',
  video_url: 'https://example.com/remo',
};

beforeEach(() => {
  reply = { data: [SEARCH_ROW], error: null };
  rpc = jest.fn(() => Promise.resolve(reply));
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
    .mockReturnValue({ rpc, from } as unknown as ReturnType<typeof getSupabase>);
});

const LEAKY_ERROR = {
  code: '23514',
  message: 'new row for relation "exercises" violates check constraint (Mi remo secreto)',
  details: 'Failing row contains (Mi remo secreto)',
};

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Se esperaba un rechazo y la promesa se resolvió.');
}

describe('exercisesRepository.search', () => {
  it('llama a la RPC con el texto y el tope por defecto', async () => {
    await exercisesRepository.search('banca');

    expect(rpc).toHaveBeenCalledWith('search_exercises', {
      p_query: 'banca',
      p_limit: EXERCISE_SEARCH_LIMIT,
    });
  });

  it('manda el texto normalizado: sin espacios de más y con el tope de la RPC', async () => {
    await exercisesRepository.search('  press   banca ');
    await exercisesRepository.search('x'.repeat(FOOD_QUERY_MAX_LENGTH + 30));

    expect(rpc).toHaveBeenNthCalledWith(1, 'search_exercises', {
      p_query: 'press banca',
      p_limit: EXERCISE_SEARCH_LIMIT,
    });
    expect(rpc).toHaveBeenNthCalledWith(2, 'search_exercises', {
      p_query: 'x'.repeat(FOOD_QUERY_MAX_LENGTH),
      p_limit: EXERCISE_SEARCH_LIMIT,
    });
  });

  it('respeta un tope distinto si se pide', async () => {
    await exercisesRepository.search('', 10);

    expect(rpc).toHaveBeenCalledWith('search_exercises', { p_query: '', p_limit: 10 });
  });

  it('devuelve los ejercicios con su grupo, material y origen', async () => {
    await expect(exercisesRepository.search('banca')).resolves.toEqual([
      {
        id: 'ex-1',
        name: 'Press banca',
        muscleGroup: 'Pecho',
        equipment: 'Barra',
        instructions: null,
        videoUrl: null,
        source: 'seed',
        isOwn: false,
      },
    ]);
  });

  it('distingue uno propio y conserva sus instrucciones y su vídeo', async () => {
    reply = {
      data: [
        {
          ...SEARCH_ROW,
          id: 'own',
          instructions: 'Con calma.',
          video_url: 'https://example.com/v',
          source: 'custom',
          is_own: true,
        },
      ],
      error: null,
    };

    await expect(exercisesRepository.search('')).resolves.toMatchObject([
      {
        id: 'own',
        instructions: 'Con calma.',
        videoUrl: 'https://example.com/v',
        source: 'custom',
        isOwn: true,
      },
    ]);
  });

  it('un dato vacío o de espacios es como no tenerlo', async () => {
    reply = {
      data: [
        { ...SEARCH_ROW, muscle_group: '', equipment: '  ', instructions: ' ', video_url: '' },
      ],
      error: null,
    };

    await expect(exercisesRepository.search('')).resolves.toMatchObject([
      { muscleGroup: null, equipment: null, instructions: null, videoUrl: null },
    ]);
  });

  it('sin resultados devuelve una lista vacía', async () => {
    reply = { data: [], error: null };

    await expect(exercisesRepository.search('zzz')).resolves.toEqual([]);
  });

  it('una fila con una forma inesperada es un AppError «unknown», no una lista a medias', async () => {
    reply = { data: [SEARCH_ROW, { id: 'solo-el-id' }], error: null };

    const error = await rejection(exercisesRepository.search('banca'));

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'unknown' });
  });

  it('un origen que no es del catálogo cerrado también es un AppError «unknown»', async () => {
    reply = { data: [{ ...SEARCH_ROW, source: 'otro' }], error: null };

    await expect(rejection(exercisesRepository.search('banca'))).resolves.toMatchObject({
      code: 'unknown',
    });
  });

  it('una respuesta que no es una lista es un AppError «unknown»', async () => {
    reply = { data: null, error: null };

    await expect(rejection(exercisesRepository.search('banca'))).resolves.toMatchObject({
      code: 'unknown',
    });
  });

  it('un fallo del servidor es un AppError sin su mensaje', async () => {
    reply = { data: null, error: LEAKY_ERROR };

    const error = await rejection(exercisesRepository.search('banca'));

    expect(error).toBeInstanceOf(AppError);
    expect(JSON.stringify(error)).not.toContain('secreto');
    expect((error as AppError).message).not.toContain('secreto');
  });

  it('sin red es un AppError «network»', async () => {
    rpc.mockRejectedValueOnce(new TypeError('Network request failed'));

    await expect(rejection(exercisesRepository.search('banca'))).resolves.toMatchObject({
      code: 'network',
    });
  });
});

describe('exercisesRepository.get', () => {
  beforeEach(() => {
    reply = { data: TABLE_ROW, error: null };
  });

  it('lee un ejercicio por su id', async () => {
    await exercisesRepository.get('ex-1');

    expect(from).toHaveBeenCalledWith('exercises');
    expect(select).toHaveBeenCalledWith(COLUMNS);
    expect(eq).toHaveBeenCalledWith('id', 'ex-1');
  });

  it('lo devuelve entero, y es propio si tiene dueño', async () => {
    await expect(exercisesRepository.get('ex-1')).resolves.toEqual({
      id: 'ex-1',
      name: 'Mi remo',
      muscleGroup: 'Espalda',
      equipment: null,
      instructions: 'Espalda recta.',
      videoUrl: 'https://example.com/remo',
      source: 'custom',
      isOwn: true,
    });
  });

  it('uno del catálogo (sin dueño) no es propio', async () => {
    reply = { data: { ...TABLE_ROW, owner_id: null, source: 'seed' }, error: null };

    await expect(exercisesRepository.get('ex-1')).resolves.toMatchObject({
      isOwn: false,
      source: 'seed',
    });
  });

  it('si no existe o no se ve, devuelve null', async () => {
    reply = { data: null, error: null };

    await expect(exercisesRepository.get('nada')).resolves.toBeNull();
  });

  it('una forma inesperada es un AppError «unknown»', async () => {
    reply = { data: { id: 'solo-el-id' }, error: null };

    await expect(rejection(exercisesRepository.get('ex-1'))).resolves.toMatchObject({
      code: 'unknown',
    });
  });

  it('un fallo es un AppError sin su mensaje', async () => {
    reply = { data: null, error: LEAKY_ERROR };

    const error = await rejection(exercisesRepository.get('ex-1'));

    expect(error).toBeInstanceOf(AppError);
    expect(JSON.stringify(error)).not.toContain('secreto');
  });
});

describe('exercisesRepository.create', () => {
  beforeEach(() => {
    reply = { data: TABLE_ROW, error: null };
  });

  it('inserta un ejercicio con el dueño y sin `source` (es propio por defecto) y devuelve la fila', async () => {
    const exercise = await exercisesRepository.create('pro-1', INPUT);

    expect(from).toHaveBeenCalledWith('exercises');
    expect(insert).toHaveBeenCalledWith({ owner_id: 'pro-1', ...COLUMNS_OF_INPUT });
    expect(insert.mock.calls[0]?.[0]).not.toHaveProperty('source');
    expect(select).toHaveBeenCalledWith(COLUMNS);
    expect(exercise).toMatchObject({ id: 'ex-1', name: 'Mi remo', isOwn: true });
  });

  it('un rechazo de la base (CHECK) es un AppError «validation» sin su mensaje', async () => {
    reply = { data: null, error: LEAKY_ERROR };

    const error = await rejection(exercisesRepository.create('pro-1', INPUT));

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'validation' });
    expect(JSON.stringify(error)).not.toContain('secreto');
  });

  it('sin red es un AppError «network»', async () => {
    single.mockRejectedValueOnce(new TypeError('Network request failed'));

    await expect(rejection(exercisesRepository.create('pro-1', INPUT))).resolves.toMatchObject({
      code: 'network',
    });
  });
});

describe('exercisesRepository.update', () => {
  beforeEach(() => {
    reply = { data: TABLE_ROW, error: null };
  });

  it('actualiza solo las columnas del formulario, por id, y devuelve la fila', async () => {
    const exercise = await exercisesRepository.update('ex-1', INPUT);

    expect(update).toHaveBeenCalledWith(COLUMNS_OF_INPUT);
    expect(update.mock.calls[0]?.[0]).not.toHaveProperty('owner_id');
    expect(update.mock.calls[0]?.[0]).not.toHaveProperty('source');
    expect(eq).toHaveBeenCalledWith('id', 'ex-1');
    expect(select).toHaveBeenCalledWith(COLUMNS);
    expect(exercise).toMatchObject({ id: 'ex-1', isOwn: true });
  });

  it('si no es suyo (o no existe, o es del catálogo) la base no toca ninguna fila y es «not_found»', async () => {
    reply = { data: null, error: { code: 'PGRST116', message: 'The result contains 0 rows' } };

    await expect(rejection(exercisesRepository.update('ajeno', INPUT))).resolves.toMatchObject({
      code: 'not_found',
    });
  });

  it('un rechazo de la base (CHECK) es un AppError «validation»', async () => {
    reply = { data: null, error: LEAKY_ERROR };

    await expect(rejection(exercisesRepository.update('ex-1', INPUT))).resolves.toMatchObject({
      code: 'validation',
    });
  });
});
