import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import { checkinRecordsRepository } from '../checkin-records-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

const mockGetSupabase = jest.mocked(getSupabase);

type Reply = { data: unknown; error: { code?: string; message?: string } | null };
type Call = readonly [table: string, method: string, ...args: unknown[]];

let replies: Record<string, Reply>;
let calls: Call[];

/** El constructor de consultas simulado: cada método se apunta (con su tabla) y devuelve el mismo; al esperarlo, da la respuesta de su tabla. */
function makeBuilder(table: string) {
  const builder: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'in', 'order', 'limit', 'maybeSingle']) {
    builder[method] = jest.fn((...args: unknown[]) => {
      calls.push([table, method, ...args]);
      return builder;
    });
  }
  builder.then = (resolve: (value: Reply) => unknown) =>
    Promise.resolve(replies[table] ?? { data: [], error: null }).then(resolve);
  return builder;
}

let rpcReply: Reply;
let rpcCalls: unknown[][];

beforeEach(() => {
  replies = {};
  calls = [];
  rpcCalls = [];
  rpcReply = { data: { id: 'c-1', status: 'reviewed' }, error: null };
  mockGetSupabase.mockReset().mockReturnValue({
    from: jest.fn(makeBuilder),
    rpc: jest.fn((...args: unknown[]) => {
      rpcCalls.push(args);
      return Promise.resolve(rpcReply);
    }),
  } as unknown as ReturnType<typeof getSupabase>);
});

const SUBMITTED = {
  id: 'c-1',
  client_id: 'cli-1',
  due_on: '2026-12-07',
  status: 'submitted',
  submitted_at: '2026-12-08T10:00:00+00:00',
  reviewed_at: null,
  professional_feedback: null,
};

const codeOf = async (work: () => Promise<unknown>): Promise<unknown> => {
  try {
    await work();
  } catch (error) {
    return error instanceof AppError ? error.code : error;
  }
  return null;
};

describe('checkinRecordsRepository.inbox', () => {
  it('pide los enviados sin revisar, los más antiguos primero, con el nombre del cliente y un tope', async () => {
    replies = {
      checkins: {
        data: [{ ...SUBMITTED, profiles: { full_name: 'Eva' } }],
        error: null,
      },
    };

    const inbox = await checkinRecordsRepository.inbox();

    expect(calls).toEqual([
      [
        'checkins',
        'select',
        'id, client_id, due_on, status, submitted_at, reviewed_at, professional_feedback, profiles!checkins_client_fkey(full_name)',
      ],
      ['checkins', 'eq', 'status', 'submitted'],
      ['checkins', 'order', 'submitted_at', { ascending: true }],
      ['checkins', 'limit', 100],
    ]);
    expect(inbox).toEqual([
      {
        id: 'c-1',
        clientId: 'cli-1',
        dueOn: '2026-12-07',
        status: 'submitted',
        submittedAt: '2026-12-08T10:00:00+00:00',
        reviewedAt: null,
        feedback: null,
        clientName: 'Eva',
      },
    ]);
  });

  it('los ordena: el que más lleva esperando, primero', async () => {
    replies = {
      checkins: {
        data: [
          { ...SUBMITTED, id: 'late', submitted_at: '2026-12-10T10:00:00+00:00', profiles: null },
          { ...SUBMITTED, id: 'early', submitted_at: '2026-12-08T10:00:00+00:00', profiles: null },
        ],
        error: null,
      },
    };
    expect((await checkinRecordsRepository.inbox()).map((item) => item.id)).toEqual([
      'early',
      'late',
    ]);
  });

  it('sin check-ins devuelve una lista vacía', async () => {
    replies = { checkins: { data: [], error: null } };
    expect(await checkinRecordsRepository.inbox()).toEqual([]);
  });

  it('una fila que no tiene la forma esperada da unknown', async () => {
    replies = { checkins: { data: [{ id: 'c-1' }], error: null } };
    expect(await codeOf(() => checkinRecordsRepository.inbox())).toBe('unknown');
  });

  it('un fallo del servidor se traduce a un AppError', async () => {
    replies = { checkins: { data: null, error: { code: '57014', message: 'caído' } } };
    expect(await codeOf(() => checkinRecordsRepository.inbox())).toBe('server');
  });
});

describe('checkinRecordsRepository.forClient', () => {
  it('pide los enviados y revisados de ese cliente, el día más reciente primero, con un tope', async () => {
    replies = {
      checkins: {
        data: [
          { ...SUBMITTED, id: 'a', due_on: '2026-11-30' },
          {
            ...SUBMITTED,
            id: 'b',
            due_on: '2026-12-07',
            status: 'reviewed',
            reviewed_at: '2026-12-09T08:00:00+00:00',
            professional_feedback: 'Bien',
          },
        ],
        error: null,
      },
    };

    const records = await checkinRecordsRepository.forClient('cli-1');

    expect(calls).toEqual([
      [
        'checkins',
        'select',
        'id, client_id, due_on, status, submitted_at, reviewed_at, professional_feedback',
      ],
      ['checkins', 'eq', 'client_id', 'cli-1'],
      ['checkins', 'in', 'status', ['submitted', 'reviewed']],
      ['checkins', 'order', 'due_on', { ascending: false }],
      ['checkins', 'limit', 60],
    ]);
    expect(records.map((record) => record.id)).toEqual(['b', 'a']);
    expect(records[0]).toMatchObject({ feedback: 'Bien', reviewedAt: '2026-12-09T08:00:00+00:00' });
  });

  it('una fila con otra forma da unknown (un pendiente no debería llegar)', async () => {
    replies = { checkins: { data: [{ ...SUBMITTED, status: 'pending' }], error: null } };
    expect(await codeOf(() => checkinRecordsRepository.forClient('cli-1'))).toBe('unknown');
  });

  it('un fallo de red se traduce a un AppError', async () => {
    replies = { checkins: { data: null, error: { message: 'Failed to fetch' } } };
    expect(await codeOf(() => checkinRecordsRepository.forClient('cli-1'))).toBe('network');
  });
});

describe('checkinRecordsRepository.read', () => {
  const DETAIL = {
    ...SUBMITTED,
    profiles: { full_name: 'Eva' },
    template_id: 't-1',
    checkin_answers: [
      {
        question_id: 'q-2',
        question_label: 'Alfa',
        question_type: 'yes_no',
        value_number: null,
        value_text: null,
        value_json: true,
      },
      {
        question_id: 'q-1',
        question_label: 'Zeta',
        question_type: 'scale',
        value_number: 8,
        value_text: null,
        value_json: null,
      },
    ],
  };

  it('lee el check-in con sus respuestas y las ordena como las preguntas de su cuestionario', async () => {
    replies = {
      checkins: { data: DETAIL, error: null },
      checkin_questions: {
        data: [
          { id: 'q-2', position: 1, config: {} },
          { id: 'q-1', position: 0, config: {} },
        ],
        error: null,
      },
    };

    const detail = await checkinRecordsRepository.read('c-1');

    expect(calls).toEqual([
      [
        'checkins',
        'select',
        'id, client_id, due_on, status, submitted_at, reviewed_at, professional_feedback, profiles!checkins_client_fkey(full_name), template_id, checkin_answers(question_id, question_label, question_type, value_number, value_text, value_json)',
      ],
      ['checkins', 'eq', 'id', 'c-1'],
      ['checkins', 'in', 'status', ['submitted', 'reviewed']],
      ['checkins', 'maybeSingle'],
      ['checkin_questions', 'select', 'id, position, config'],
      ['checkin_questions', 'eq', 'template_id', 't-1'],
    ]);
    expect(detail?.clientName).toBe('Eva');
    expect(detail?.answers.map((answer) => answer.questionId)).toEqual(['q-1', 'q-2']);
    expect(detail?.answers[0]?.answer).toEqual({ type: 'scale', value: 8 });
    expect(detail?.answers[1]?.answer).toEqual({ type: 'yes_no', value: true });
  });

  it('una respuesta numérica lleva la unidad de SU pregunta', async () => {
    const steps = { ...DETAIL.checkin_answers[1], question_type: 'number', value_number: 8500 };
    replies = {
      checkins: { data: { ...DETAIL, checkin_answers: [steps] }, error: null },
      checkin_questions: {
        data: [
          { id: 'q-1', position: 0, config: { min: 0, unit: 'pasos' } },
          { id: 'q-2', position: 1, config: { unit: 'kg' } },
        ],
        error: null,
      },
    };
    const detail = await checkinRecordsRepository.read('c-1');
    expect(detail?.answers[0]?.answer).toEqual({ type: 'number', value: 8500, unit: 'pasos' });
  });

  it('si no se conocen las preguntas (cuestionario borrado) las respuestas se ordenan por texto', async () => {
    replies = {
      checkins: { data: DETAIL, error: null },
      checkin_questions: { data: [], error: null },
    };
    const detail = await checkinRecordsRepository.read('c-1');
    expect(detail?.answers.map((answer) => answer.label)).toEqual(['Alfa', 'Zeta']);
  });

  it('un check-in que no existe o no se ve da null, sin pedir las preguntas', async () => {
    replies = { checkins: { data: null, error: null } };
    expect(await checkinRecordsRepository.read('c-1')).toBeNull();
    expect(calls.some(([table]) => table === 'checkin_questions')).toBe(false);
  });

  it('una respuesta con un valor que no encaja con su tipo da unknown', async () => {
    replies = {
      checkins: {
        data: {
          ...DETAIL,
          checkin_answers: [{ ...DETAIL.checkin_answers[1], value_number: null }],
        },
        error: null,
      },
      checkin_questions: { data: [], error: null },
    };
    expect(await codeOf(() => checkinRecordsRepository.read('c-1'))).toBe('unknown');
  });

  it('unas posiciones con otra forma dan unknown', async () => {
    replies = {
      checkins: { data: DETAIL, error: null },
      checkin_questions: { data: [{ id: 'q-1' }], error: null },
    };
    expect(await codeOf(() => checkinRecordsRepository.read('c-1'))).toBe('unknown');
  });

  it('un check-in con otra forma da unknown', async () => {
    replies = { checkins: { data: { id: 'c-1' }, error: null } };
    expect(await codeOf(() => checkinRecordsRepository.read('c-1'))).toBe('unknown');
  });

  it('un fallo al leer las posiciones se traduce a un AppError', async () => {
    replies = {
      checkins: { data: DETAIL, error: null },
      checkin_questions: { data: null, error: { code: '57014', message: 'caído' } },
    };
    expect(await codeOf(() => checkinRecordsRepository.read('c-1'))).toBe('server');
  });
});

describe('checkinRecordsRepository.review', () => {
  it('llama a review_checkin con el comentario', async () => {
    await checkinRecordsRepository.review('c-1', 'Buen trabajo');
    expect(rpcCalls).toEqual([
      ['review_checkin', { p_checkin_id: 'c-1', p_feedback: 'Buen trabajo' }],
    ]);
  });

  it('sin comentario no manda el argumento (la RPC lo toma como nulo)', async () => {
    await checkinRecordsRepository.review('c-1', null);
    expect(rpcCalls).toEqual([['review_checkin', { p_checkin_id: 'c-1' }]]);
  });

  it('un error de la RPC se traduce a su código', async () => {
    rpcReply = { data: null, error: { code: 'P0001', message: 'conflict' } };
    expect(await codeOf(() => checkinRecordsRepository.review('c-1', null))).toBe('conflict');
    rpcReply = { data: null, error: { code: '42501', message: 'not_linked' } };
    expect(await codeOf(() => checkinRecordsRepository.review('c-1', null))).toBe('not_linked');
    rpcReply = { data: null, error: { code: '22023', message: 'validation' } };
    expect(await codeOf(() => checkinRecordsRepository.review('c-1', 'x'))).toBe('validation');
  });

  it('una respuesta que no es el check-in revisado da unknown', async () => {
    rpcReply = { data: { id: 'c-1', status: 'submitted' }, error: null };
    expect(await codeOf(() => checkinRecordsRepository.review('c-1', null))).toBe('unknown');
    rpcReply = { data: null, error: null };
    expect(await codeOf(() => checkinRecordsRepository.review('c-1', null))).toBe('unknown');
  });
});
