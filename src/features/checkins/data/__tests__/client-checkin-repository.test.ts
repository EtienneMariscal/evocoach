import { AppError } from '@/core/errors';
import { enqueueSyncWrite } from '@/core/offline';
import { getSupabase } from '@/core/supabase';

import { clientCheckinRepository } from '../client-checkin-repository';

jest.unmock('@/features/checkins/data/client-checkin-repository');
jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));
jest.mock('@/core/offline', () => ({
  ...jest.requireActual<object>('@/core/offline'),
  enqueueSyncWrite: jest.fn(),
}));

const mockGetSupabase = jest.mocked(getSupabase);
const enqueue = jest.mocked(enqueueSyncWrite);

type Reply = { data: unknown; error: { code?: string; message?: string } | null };
type Call = readonly [table: string, method: string, ...args: unknown[]];

let replies: Record<string, Reply>;
let calls: Call[];

/** El constructor de consultas simulado: cada método se apunta (con su tabla) y devuelve el mismo; al esperarlo, da la respuesta de su tabla. */
function makeBuilder(table: string) {
  const builder: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'is', 'order', 'limit']) {
    builder[method] = jest.fn((...args: unknown[]) => {
      calls.push([table, method, ...args]);
      return builder;
    });
  }
  builder.then = (resolve: (value: Reply) => unknown) =>
    Promise.resolve(replies[table] ?? { data: [], error: null }).then(resolve);
  return builder;
}

beforeEach(() => {
  replies = {};
  calls = [];
  enqueue.mockReset().mockResolvedValue(undefined);
  mockGetSupabase
    .mockReset()
    .mockReturnValue({ from: jest.fn(makeBuilder) } as unknown as ReturnType<typeof getSupabase>);
});

const LINK = { data: [{ professional_id: 'pro-1' }], error: null };
const CHECKIN = { data: [{ id: 'c-1', due_on: '2026-12-14', template_id: 't-1' }], error: null };
const QUESTIONS = {
  data: [
    {
      id: 'q-2',
      template_id: 't-1',
      position: 1,
      type: 'yes_no',
      label: '¿Dormiste bien?',
      help: null,
      required: false,
      config: {},
    },
    {
      id: 'q-1',
      template_id: 't-1',
      position: 0,
      type: 'scale',
      label: 'Energía',
      help: 'De 1 a 10',
      required: true,
      config: {},
    },
  ],
  error: null,
};

const codeOf = async (work: () => Promise<unknown>): Promise<unknown> => {
  try {
    await work();
  } catch (error) {
    return error instanceof AppError ? error.code : error;
  }
  return null;
};

describe('clientCheckinRepository.pending', () => {
  it('lee el vínculo activo, su check-in pendiente más reciente y las preguntas vigentes de su plantilla', async () => {
    replies = { client_links: LINK, checkins: CHECKIN, checkin_questions: QUESTIONS };

    const pending = await clientCheckinRepository.pending('cli-1');

    expect(calls).toEqual([
      ['client_links', 'select', 'professional_id'],
      ['client_links', 'eq', 'client_id', 'cli-1'],
      ['client_links', 'eq', 'status', 'active'],
      ['client_links', 'limit', 1],
      ['checkins', 'select', 'id, due_on, template_id'],
      ['checkins', 'eq', 'client_id', 'cli-1'],
      ['checkins', 'eq', 'professional_id', 'pro-1'],
      ['checkins', 'eq', 'status', 'pending'],
      ['checkins', 'order', 'due_on', { ascending: false }],
      ['checkins', 'limit', 1],
      [
        'checkin_questions',
        'select',
        'id, template_id, position, type, label, help, required, config',
      ],
      ['checkin_questions', 'eq', 'template_id', 't-1'],
      ['checkin_questions', 'is', 'archived_at', null],
      ['checkin_questions', 'order', 'position'],
    ]);
    expect(pending).toEqual({
      id: 'c-1',
      dueOn: '2026-12-14',
      templateId: 't-1',
      questions: [
        {
          id: 'q-1',
          templateId: 't-1',
          position: 0,
          type: 'scale',
          label: 'Energía',
          help: 'De 1 a 10',
          required: true,
          config: {},
        },
        {
          id: 'q-2',
          templateId: 't-1',
          position: 1,
          type: 'yes_no',
          label: '¿Dormiste bien?',
          help: null,
          required: false,
          config: {},
        },
      ],
    });
  });

  it('sin vínculo activo no pide nada más y da `null`', async () => {
    replies = { client_links: { data: [], error: null }, checkins: CHECKIN };

    expect(await clientCheckinRepository.pending('cli-1')).toBeNull();
    expect(new Set(calls.map(([table]) => table))).toEqual(new Set(['client_links']));
  });

  it('sin check-in pendiente no pide las preguntas y da `null`', async () => {
    replies = { client_links: LINK, checkins: { data: [], error: null } };

    expect(await clientCheckinRepository.pending('cli-1')).toBeNull();
    expect(new Set(calls.map(([table]) => table))).toEqual(new Set(['client_links', 'checkins']));
  });

  it('un cuestionario sin preguntas vigentes es un check-in sin preguntas', async () => {
    replies = {
      client_links: LINK,
      checkins: CHECKIN,
      checkin_questions: { data: [], error: null },
    };

    expect(await clientCheckinRepository.pending('cli-1')).toMatchObject({
      id: 'c-1',
      questions: [],
    });
  });

  it.each(['client_links', 'checkins', 'checkin_questions'])(
    'un fallo de la lectura de %s lanza un AppError (nunca el mensaje del servidor)',
    async (table) => {
      replies = {
        client_links: LINK,
        checkins: CHECKIN,
        checkin_questions: QUESTIONS,
        [table]: {
          data: null,
          error: { code: '42501', message: 'permiso denegado en tabla secreta' },
        },
      };

      const error = await clientCheckinRepository
        .pending('cli-1')
        .catch((reason: unknown) => reason);

      expect(error).toBeInstanceOf(AppError);
      expect(String((error as AppError).message)).not.toContain('secreta');
    },
  );

  it.each([
    [
      'un vínculo con otra forma',
      { client_links: { data: [{ professional_id: 7 }], error: null } },
    ],
    ['un check-in con otra forma', { checkins: { data: [{ id: 'c-1' }], error: null } }],
    [
      'una pregunta con otra forma',
      { checkin_questions: { data: [{ id: 'q-1', type: 'otro' }], error: null } },
    ],
  ])('%s lanza `unknown`', async (_name, override) => {
    replies = { client_links: LINK, checkins: CHECKIN, checkin_questions: QUESTIONS, ...override };

    expect(await codeOf(() => clientCheckinRepository.pending('cli-1'))).toBe('unknown');
  });
});

describe('clientCheckinRepository.submit', () => {
  it('guarda el envío en la cola con la forma del contrato de `submit_checkin`', async () => {
    await clientCheckinRepository.submit({
      clientId: 'cli-1',
      checkinId: 'c-1',
      answers: [
        { questionId: 'q-1', value: 8 },
        { questionId: 'q-2', value: false },
        { questionId: 'q-3', value: ['A', 'B'] },
        { questionId: 'q-4', value: 'Bien' },
      ],
      submittedAt: '2026-12-14T09:30:00.000Z',
    });

    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledWith('cli-1', {
      entity: 'checkin',
      op: 'submit',
      payload: {
        checkin_id: 'c-1',
        answers: [
          { question_id: 'q-1', value: 8 },
          { question_id: 'q-2', value: false },
          { question_id: 'q-3', value: ['A', 'B'] },
          { question_id: 'q-4', value: 'Bien' },
        ],
        submitted_at: '2026-12-14T09:30:00.000Z',
      },
    });
  });

  it('un check-in sin respuestas también se envía (todas las preguntas eran opcionales)', async () => {
    await clientCheckinRepository.submit({
      clientId: 'cli-1',
      checkinId: 'c-1',
      answers: [],
      submittedAt: '2026-12-14T09:30:00.000Z',
    });

    expect(enqueue).toHaveBeenCalledWith(
      'cli-1',
      expect.objectContaining({ payload: expect.objectContaining({ answers: [] }) }),
    );
  });

  it('si no se pudo guardar, lanza el fallo de la cola', async () => {
    enqueue.mockRejectedValue(new AppError('local_storage'));

    expect(
      await codeOf(() =>
        clientCheckinRepository.submit({
          clientId: 'cli-1',
          checkinId: 'c-1',
          answers: [],
          submittedAt: '2026-12-14T09:30:00.000Z',
        }),
      ),
    ).toBe('local_storage');
  });
});
