import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import { CHECKIN_TEMPLATE_LIST_LIMIT, type QuestionInput } from '../../domain/question';
import { checkinsRepository } from '../checkins-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

const mockGetSupabase = jest.mocked(getSupabase);

type Reply = { data: unknown; error: { code?: string; message?: string } | null };
type Call = readonly [method: string, ...args: unknown[]];

/** El constructor de consultas simulado: cada método se apunta y devuelve el mismo; al esperarlo, da la respuesta. */
function makeBuilder(replies: () => Reply, calls: Call[]) {
  const builder: Record<string, unknown> = {};
  for (const method of [
    'select',
    'eq',
    'is',
    'order',
    'limit',
    'insert',
    'update',
    'single',
    'maybeSingle',
  ]) {
    builder[method] = jest.fn((...args: unknown[]) => {
      calls.push([method, ...args]);
      return builder;
    });
  }
  builder.then = (resolve: (value: Reply) => unknown) => Promise.resolve(replies()).then(resolve);
  return builder;
}

let replies: Reply[];
let calls: Call[];
let tables: string[];
let rpc: jest.Mock;

/** Cada consulta consume la siguiente respuesta; si no queda ninguna, repite la última. */
function nextReply(): Reply {
  const reply = replies.length > 1 ? replies.shift() : replies[0];
  return reply ?? { data: null, error: null };
}

beforeEach(() => {
  replies = [{ data: null, error: null }];
  calls = [];
  tables = [];
  rpc = jest.fn((name: string, args: unknown) => {
    calls.push(['rpc', name, args]);
    return Promise.resolve(nextReply());
  });
  const from = jest.fn((table: string) => {
    tables.push(table);
    return makeBuilder(nextReply, calls);
  });
  mockGetSupabase
    .mockReset()
    .mockReturnValue({ from, rpc } as unknown as ReturnType<typeof getSupabase>);
});

const called = (method: string) => calls.filter((call) => call[0] === method);

const QUESTION_ROW = {
  id: 'q-1',
  template_id: 't-1',
  position: 0,
  type: 'number',
  label: 'Peso',
  help: null,
  required: true,
  config: { min: 30, max: 200, unit: 'kg' },
};

const INPUT: QuestionInput = {
  type: 'single_choice',
  label: '¿Cómo has dormido?',
  help: 'Anoche',
  required: true,
  config: { options: ['Bien', 'Regular'] },
};

describe('checkinsRepository.list', () => {
  it('pide las plantillas vigentes con sus preguntas vigentes contadas, con tope', async () => {
    replies = [
      {
        data: [
          {
            id: 't-1',
            name: 'Semanal',
            created_at: '2026-12-01T10:00:00Z',
            checkin_questions: [{ count: 4 }],
          },
        ],
        error: null,
      },
    ];

    const templates = await checkinsRepository.list();

    expect(tables).toEqual(['checkin_templates']);
    expect(calls).toEqual([
      ['select', 'id, name, created_at, checkin_questions(count)'],
      ['is', 'archived_at', null],
      ['is', 'checkin_questions.archived_at', null],
      // El tope es parte del contrato (ADR 0063): se compara con el número, no con la constante, para que cambiarlo avise.
      ['limit', 200],
    ]);
    expect(CHECKIN_TEMPLATE_LIST_LIMIT).toBe(200);
    expect(templates).toEqual([
      { id: 't-1', name: 'Semanal', questionCount: 4, createdAt: '2026-12-01T10:00:00Z' },
    ]);
  });

  it('una plantilla sin preguntas llega con el recuento vacío: cero', async () => {
    replies = [
      {
        data: [
          { id: 't-1', name: 'Vacío', created_at: '2026-12-01T10:00:00Z', checkin_questions: [] },
        ],
        error: null,
      },
    ];

    expect((await checkinsRepository.list())[0]?.questionCount).toBe(0);
  });

  it('sin plantillas, una lista vacía', async () => {
    replies = [{ data: [], error: null }];

    expect(await checkinsRepository.list()).toEqual([]);
  });

  it('una respuesta que no es la esperada es unknown', async () => {
    replies = [{ data: [{ id: 1 }], error: null }];

    await expect(checkinsRepository.list()).rejects.toMatchObject({ code: 'unknown' });
  });

  it('un fallo del servidor sale como su código, nunca con su mensaje', async () => {
    replies = [{ data: null, error: { code: '23505', message: 'secreto del servidor' } }];

    const failure = await checkinsRepository.list().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'conflict' });
    expect(JSON.stringify(failure)).not.toContain('secreto');
  });
});

describe('checkinsRepository.read', () => {
  it('pide UNA plantilla vigente con sus preguntas vigentes y las devuelve tipadas', async () => {
    replies = [
      { data: { id: 't-1', name: 'Semanal', checkin_questions: [QUESTION_ROW] }, error: null },
    ];

    const template = await checkinsRepository.read('t-1');

    expect(tables).toEqual(['checkin_templates']);
    expect(calls).toEqual([
      [
        'select',
        'id, name, checkin_questions(id, template_id, position, type, label, help, required, config)',
      ],
      ['eq', 'id', 't-1'],
      ['is', 'archived_at', null],
      ['is', 'checkin_questions.archived_at', null],
      ['maybeSingle'],
    ]);
    expect(template).toEqual({
      id: 't-1',
      name: 'Semanal',
      questions: [
        {
          id: 'q-1',
          templateId: 't-1',
          position: 0,
          type: 'number',
          label: 'Peso',
          help: null,
          required: true,
          config: { min: 30, max: 200, unit: 'kg' },
        },
      ],
    });
  });

  it('conserva la posición y la ayuda de cada pregunta', async () => {
    replies = [
      {
        data: {
          id: 't-1',
          name: 'Semanal',
          checkin_questions: [{ ...QUESTION_ROW, id: 'q-3', position: 3, help: 'En ayunas' }],
        },
        error: null,
      },
    ];

    const template = await checkinsRepository.read('t-1');

    expect(template?.questions[0]).toMatchObject({ id: 'q-3', position: 3, help: 'En ayunas' });
  });

  it('si la plantilla ya no está (archivada, ajena, borrada), es null', async () => {
    replies = [{ data: null, error: null }];

    expect(await checkinsRepository.read('t-9')).toBeNull();
  });

  it('lee cada tipo de configuración y descarta lo que no conoce', async () => {
    replies = [
      {
        data: {
          id: 't-1',
          name: 'N',
          checkin_questions: [
            {
              ...QUESTION_ROW,
              id: 'a',
              type: 'single_choice',
              config: { options: ['A', 'B'], raro: 1 },
            },
            { ...QUESTION_ROW, id: 'b', type: 'text', config: { max_length: 300 } },
            { ...QUESTION_ROW, id: 'c', type: 'number', config: { step: 0.5 } },
            { ...QUESTION_ROW, id: 'd', type: 'scale', config: {} },
          ],
        },
        error: null,
      },
    ];

    const template = await checkinsRepository.read('t-1');

    expect(template?.questions.map((question) => question.config)).toEqual([
      { options: ['A', 'B'] },
      { max_length: 300 },
      { step: 0.5 },
      {},
    ]);
  });

  it('una respuesta que no es la esperada es unknown', async () => {
    replies = [{ data: { id: 't-1', name: 'N', checkin_questions: [{ id: 'q' }] }, error: null }];

    await expect(checkinsRepository.read('t-1')).rejects.toMatchObject({ code: 'unknown' });
  });

  it('un tipo de pregunta desconocido es unknown (no se pinta a medias)', async () => {
    replies = [
      {
        data: { id: 't-1', name: 'N', checkin_questions: [{ ...QUESTION_ROW, type: 'otro' }] },
        error: null,
      },
    ];

    await expect(checkinsRepository.read('t-1')).rejects.toMatchObject({ code: 'unknown' });
  });
});

describe('checkinsRepository.create', () => {
  it('inserta una plantilla del profesional con su nombre y devuelve el id', async () => {
    replies = [{ data: { id: 't-new' }, error: null }];

    const id = await checkinsRepository.create('pro-1', 'Semanal');

    expect(tables).toEqual(['checkin_templates']);
    expect(calls).toEqual([
      ['insert', { professional_id: 'pro-1', name: 'Semanal' }],
      ['select', 'id'],
      ['single'],
    ]);
    expect(id).toBe('t-new');
  });

  it('una respuesta sin id es unknown', async () => {
    replies = [{ data: {}, error: null }];

    await expect(checkinsRepository.create('pro-1', 'x')).rejects.toMatchObject({
      code: 'unknown',
    });
  });

  it('un fallo de la base (RLS, nombre) sale como su código', async () => {
    replies = [{ data: null, error: { code: '23514' } }];

    await expect(checkinsRepository.create('pro-1', 'x')).rejects.toBeInstanceOf(AppError);
  });
});

describe('checkinsRepository.rename', () => {
  it('cambia el nombre de una plantilla vigente', async () => {
    replies = [{ data: [{ id: 't-1' }], error: null }];

    await checkinsRepository.rename('t-1', 'Quincenal');

    expect(tables).toEqual(['checkin_templates']);
    expect(calls).toEqual([
      ['update', { name: 'Quincenal' }],
      ['eq', 'id', 't-1'],
      ['is', 'archived_at', null],
      ['select', 'id'],
    ]);
  });

  it('si no tocó ninguna fila (archivada o ajena), es not_found', async () => {
    replies = [{ data: [], error: null }];

    await expect(checkinsRepository.rename('t-1', 'x')).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});

describe('checkinsRepository.archive', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-12-16T09:30:00Z') });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('archiva una plantilla vigente y la quita de «por defecto» a la vez', async () => {
    replies = [{ data: [{ id: 't-1' }], error: null }];

    await checkinsRepository.archive('t-1');

    expect(tables).toEqual(['checkin_templates']);
    expect(calls).toEqual([
      ['update', { archived_at: '2026-12-16T09:30:00.000Z', is_default: false }],
      ['eq', 'id', 't-1'],
      ['is', 'archived_at', null],
      ['select', 'id'],
    ]);
  });

  it('si no tocó ninguna fila (ya archivada), es not_found', async () => {
    replies = [{ data: [], error: null }];

    await expect(checkinsRepository.archive('t-1')).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('checkinsRepository.addQuestion', () => {
  it('añade al final: la mayor posición de la plantilla más uno', async () => {
    replies = [
      { data: [{ position: 7 }], error: null },
      { data: { id: 'q-new' }, error: null },
    ];

    const id = await checkinsRepository.addQuestion('t-1', INPUT);

    expect(tables).toEqual(['checkin_questions', 'checkin_questions']);
    expect(calls).toEqual([
      ['select', 'position'],
      ['eq', 'template_id', 't-1'],
      ['order', 'position', { ascending: false }],
      ['limit', 1],
      [
        'insert',
        {
          template_id: 't-1',
          position: 8,
          type: 'single_choice',
          label: '¿Cómo has dormido?',
          help: 'Anoche',
          required: true,
          config: { options: ['Bien', 'Regular'] },
        },
      ],
      ['select', 'id'],
      ['single'],
    ]);
    expect(id).toBe('q-new');
  });

  it('la primera pregunta de una plantilla ocupa la posición 0', async () => {
    replies = [
      { data: [], error: null },
      { data: { id: 'q-new' }, error: null },
    ];

    await checkinsRepository.addQuestion('t-1', INPUT);

    expect(called('insert')[0]?.[1]).toMatchObject({ position: 0 });
  });

  it('una posición 0 existente da la 1 (el cero no cuenta como «no hay»)', async () => {
    replies = [
      { data: [{ position: 0 }], error: null },
      { data: { id: 'q-new' }, error: null },
    ];

    await checkinsRepository.addQuestion('t-1', INPUT);

    expect(called('insert')[0]?.[1]).toMatchObject({ position: 1 });
  });

  it('manda la ayuda vacía como null y la configuración sin claves de más', async () => {
    replies = [
      { data: [], error: null },
      { data: { id: 'q-new' }, error: null },
    ];

    await checkinsRepository.addQuestion('t-1', {
      type: 'number',
      label: 'Peso',
      help: null,
      required: false,
      config: { min: 0, unit: 'kg' },
    });

    expect(called('insert')[0]?.[1]).toMatchObject({
      help: null,
      required: false,
      config: { min: 0, unit: 'kg' },
    });
  });

  it('manda cada clave de la configuración (mínimo, máximo, paso, unidad, opciones, máximo de texto)', async () => {
    replies = [
      { data: [], error: null },
      { data: { id: 'q-new' }, error: null },
    ];

    await checkinsRepository.addQuestion('t-1', {
      ...INPUT,
      config: { min: 1, max: 2, step: 0.5, unit: 'u', options: ['A', 'B'], max_length: 9 },
    });

    expect(called('insert')[0]?.[1]).toMatchObject({
      config: { min: 1, max: 2, step: 0.5, unit: 'u', options: ['A', 'B'], max_length: 9 },
    });
  });

  it('si leer la última posición falla, no se inserta nada', async () => {
    replies = [{ data: null, error: { code: '42501' } }];

    await expect(checkinsRepository.addQuestion('t-1', INPUT)).rejects.toBeInstanceOf(AppError);
    expect(called('insert')).toHaveLength(0);
  });

  it('una respuesta que no es la esperada es unknown, en la lectura y en el alta', async () => {
    replies = [{ data: [{ position: 'x' }], error: null }];
    await expect(checkinsRepository.addQuestion('t-1', INPUT)).rejects.toMatchObject({
      code: 'unknown',
    });

    replies = [
      { data: [], error: null },
      { data: {}, error: null },
    ];
    await expect(checkinsRepository.addQuestion('t-1', INPUT)).rejects.toMatchObject({
      code: 'unknown',
    });
  });
});

describe('checkinsRepository.replaceQuestion', () => {
  it('llama a la RPC con la pregunta y su contenido nuevo, y devuelve el id de la nueva', async () => {
    replies = [{ data: 'q-new', error: null }];

    const id = await checkinsRepository.replaceQuestion('q-old', INPUT);

    expect(calls).toEqual([
      [
        'rpc',
        'replace_checkin_question',
        {
          p_question_id: 'q-old',
          p_type: 'single_choice',
          p_label: '¿Cómo has dormido?',
          p_help: 'Anoche',
          p_required: true,
          p_config: { options: ['Bien', 'Regular'] },
        },
      ],
    ]);
    expect(id).toBe('q-new');
  });

  it('sin ayuda manda null (la RPC lo acepta)', async () => {
    replies = [{ data: 'q-new', error: null }];

    await checkinsRepository.replaceQuestion('q-old', { ...INPUT, help: null });

    expect(called('rpc')[0]?.[2]).toMatchObject({ p_help: null });
  });

  it('un id que no llega (ni vacío) es unknown', async () => {
    replies = [{ data: null, error: null }];
    await expect(checkinsRepository.replaceQuestion('q-old', INPUT)).rejects.toMatchObject({
      code: 'unknown',
    });

    replies = [{ data: '', error: null }];
    await expect(checkinsRepository.replaceQuestion('q-old', INPUT)).rejects.toMatchObject({
      code: 'unknown',
    });
  });

  it('conflict (ya la editaron) y forbidden salen como su código', async () => {
    replies = [{ data: null, error: { code: 'P0001', message: 'conflict' } }];
    await expect(checkinsRepository.replaceQuestion('q-old', INPUT)).rejects.toMatchObject({
      code: 'conflict',
    });

    replies = [{ data: null, error: { code: '42501', message: 'forbidden' } }];
    await expect(checkinsRepository.replaceQuestion('q-old', INPUT)).rejects.toMatchObject({
      code: 'forbidden',
    });
  });
});

describe('checkinsRepository.archiveQuestion', () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: new Date('2026-12-16T09:30:00Z') });
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it('archiva una pregunta vigente (nunca se borra)', async () => {
    replies = [{ data: [{ id: 'q-1' }], error: null }];

    await checkinsRepository.archiveQuestion('q-1');

    expect(tables).toEqual(['checkin_questions']);
    expect(calls).toEqual([
      ['update', { archived_at: '2026-12-16T09:30:00.000Z' }],
      ['eq', 'id', 'q-1'],
      ['is', 'archived_at', null],
      ['select', 'id'],
    ]);
  });

  it('si no tocó ninguna fila (ya archivada), es not_found', async () => {
    replies = [{ data: [], error: null }];

    await expect(checkinsRepository.archiveQuestion('q-1')).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});

describe('checkinsRepository.reorderQuestions', () => {
  it('manda la lista COMPLETA de ids en el orden nuevo a la RPC', async () => {
    replies = [{ data: null, error: null }];

    await checkinsRepository.reorderQuestions('t-1', ['b', 'a', 'c']);

    expect(calls).toEqual([
      [
        'rpc',
        'reorder_checkin_questions',
        { p_template_id: 't-1', p_question_ids: ['b', 'a', 'c'] },
      ],
    ]);
  });

  it('conflict (la lista ya no es la de la plantilla) sale como su código', async () => {
    replies = [{ data: null, error: { code: 'P0001', message: 'conflict' } }];

    await expect(checkinsRepository.reorderQuestions('t-1', ['a'])).rejects.toMatchObject({
      code: 'conflict',
    });
  });
});
