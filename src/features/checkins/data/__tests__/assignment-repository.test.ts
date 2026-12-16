import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import { checkinAssignmentRepository } from '../assignment-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

const mockGetSupabase = jest.mocked(getSupabase);

type Reply = { data: unknown; error: { code?: string; message?: string } | null };
type Call = readonly [method: string, ...args: unknown[]];

let reply: Reply;
let calls: Call[];
let tables: string[];

/** El constructor de consultas simulado: cada método se apunta y devuelve el mismo; al esperarlo, da la respuesta. */
function makeBuilder() {
  const builder: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'maybeSingle']) {
    builder[method] = jest.fn((...args: unknown[]) => {
      calls.push([method, ...args]);
      return builder;
    });
  }
  builder.then = (resolve: (value: Reply) => unknown) => Promise.resolve(reply).then(resolve);
  return builder;
}

beforeEach(() => {
  reply = { data: null, error: null };
  calls = [];
  tables = [];
  const from = jest.fn((table: string) => {
    tables.push(table);
    return makeBuilder();
  });
  const rpc = jest.fn((name: string, args: unknown) => {
    calls.push(['rpc', name, args]);
    return Promise.resolve(reply);
  });
  mockGetSupabase
    .mockReset()
    .mockReturnValue({ from, rpc } as unknown as ReturnType<typeof getSupabase>);
});

const ROW = {
  checkin_template_id: 't-1',
  checkin_weekday: 3,
  checkin_templates: { name: 'Semanal' },
};

describe('checkinAssignmentRepository.read', () => {
  it('lee el vínculo ACTIVO del cliente con la plantilla embebida y la devuelve tipada', async () => {
    reply = { data: ROW, error: null };

    const assignment = await checkinAssignmentRepository.read('c-1');

    expect(tables).toEqual(['client_links']);
    expect(calls).toEqual([
      [
        'select',
        'checkin_template_id, checkin_weekday, checkin_templates!client_links_checkin_template_fkey(name)',
      ],
      ['eq', 'client_id', 'c-1'],
      ['eq', 'status', 'active'],
      ['maybeSingle'],
    ]);
    expect(assignment).toEqual({ templateId: 't-1', templateName: 'Semanal', weekday: 3 });
  });

  it('un vínculo sin asignación (las dos columnas nulas) es null', async () => {
    reply = {
      data: { checkin_template_id: null, checkin_weekday: null, checkin_templates: null },
      error: null,
    };

    expect(await checkinAssignmentRepository.read('c-1')).toBeNull();
  });

  it('sin vínculo activo con ese cliente también es null', async () => {
    reply = { data: null, error: null };

    expect(await checkinAssignmentRepository.read('c-9')).toBeNull();
  });

  it.each([
    ['sin día', { ...ROW, checkin_weekday: null }],
    ['con un día que no existe', { ...ROW, checkin_weekday: 8 }],
    ['sin plantilla', { ...ROW, checkin_template_id: null }],
    ['con la plantilla sin resolver', { ...ROW, checkin_templates: null }],
  ])('una asignación a medias %s no cuenta: es null', async (_name, data) => {
    reply = { data, error: null };

    expect(await checkinAssignmentRepository.read('c-1')).toBeNull();
  });

  it('los siete días valen, del lunes al domingo', async () => {
    for (const day of [1, 7]) {
      reply = { data: { ...ROW, checkin_weekday: day }, error: null };
      expect((await checkinAssignmentRepository.read('c-1'))?.weekday).toBe(day);
    }
  });

  it('una respuesta que no es la esperada es unknown', async () => {
    reply = { data: { checkin_template_id: 5 }, error: null };

    await expect(checkinAssignmentRepository.read('c-1')).rejects.toMatchObject({
      code: 'unknown',
    });
  });

  it('un fallo del servidor sale como su código, nunca con su mensaje', async () => {
    reply = { data: null, error: { code: '23505', message: 'secreto del servidor' } };

    const failure = await checkinAssignmentRepository.read('c-1').catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'conflict' });
    expect(JSON.stringify(failure)).not.toContain('secreto');
  });
});

describe('checkinAssignmentRepository.assign', () => {
  it('llama a la RPC con el cliente, la plantilla y el día', async () => {
    await checkinAssignmentRepository.assign('c-1', { templateId: 't-2', weekday: 5 });

    expect(calls).toEqual([
      [
        'rpc',
        'assign_checkin_template',
        { p_client_id: 'c-1', p_template_id: 't-2', p_weekday: 5 },
      ],
    ]);
  });

  it.each([
    ['forbidden', '42501'],
    ['not_linked', '42501'],
    ['conflict', 'P0001'],
    ['validation', '22023'],
  ])('«%s» sale como su código', async (code, sqlState) => {
    reply = { data: null, error: { code: sqlState, message: code } };

    await expect(
      checkinAssignmentRepository.assign('c-1', { templateId: 't-2', weekday: 5 }),
    ).rejects.toMatchObject({ code });
  });
});

describe('checkinAssignmentRepository.clear', () => {
  it('llama a la RPC con el cliente', async () => {
    await checkinAssignmentRepository.clear('c-1');

    expect(calls).toEqual([['rpc', 'clear_checkin_assignment', { p_client_id: 'c-1' }]]);
  });

  it('not_linked sale como su código', async () => {
    reply = { data: null, error: { code: '42501', message: 'not_linked' } };

    await expect(checkinAssignmentRepository.clear('c-1')).rejects.toMatchObject({
      code: 'not_linked',
    });
  });
});
