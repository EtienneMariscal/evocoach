import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import { ACTIVE_PLAN_LIMIT, PLAN_LIST_LIMIT } from '../../domain/plan';
import { plansRepository } from '../plans-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

const mockGetSupabase = jest.mocked(getSupabase);

type Reply = { data: unknown; error: { code?: string; message?: string } | null };

let reply: Reply;
let from: jest.Mock;
let select: jest.Mock;
let isNull: jest.Mock;
let eq: jest.Mock;
let order: jest.Mock;
let limit: jest.Mock;
let insert: jest.Mock;
let insertSelect: jest.Mock;
let single: jest.Mock;
let rpc: jest.Mock;

const COLUMNS = 'id, kind, name, status, client_id, updated_at';

const ROW = {
  id: 'plan-1',
  kind: 'diet',
  name: 'Definición',
  status: 'draft',
  client_id: 'cli-1',
  updated_at: '2026-12-04T10:00:00Z',
};

beforeEach(() => {
  reply = { data: [ROW], error: null };
  limit = jest.fn(() => Promise.resolve(reply));
  order = jest.fn(() => ({ limit }));
  isNull = jest.fn(() => ({ order }));
  eq = jest.fn(() => ({ order }));
  select = jest.fn(() => ({ is: isNull, eq }));
  single = jest.fn(() => Promise.resolve(reply));
  insertSelect = jest.fn(() => ({ single }));
  insert = jest.fn(() => ({ select: insertSelect }));
  from = jest.fn(() => ({ select, insert }));
  rpc = jest.fn(() => Promise.resolve(reply));
  mockGetSupabase
    .mockReset()
    .mockReturnValue({ from, rpc } as unknown as ReturnType<typeof getSupabase>);
});

describe('plansRepository.active', () => {
  it('pide de quién es y de qué tipo cada plan vigente de un cliente, sin plantillas', async () => {
    const not = jest.fn(() => ({ limit }));
    eq.mockReturnValue({ not });
    reply = { data: [{ client_id: 'cli-1', kind: 'diet' }], error: null };

    await expect(plansRepository.active()).resolves.toEqual([{ clientId: 'cli-1', kind: 'diet' }]);

    expect(select).toHaveBeenCalledWith('client_id, kind');
    expect(eq).toHaveBeenCalledWith('status', 'active');
    expect(not).toHaveBeenCalledWith('client_id', 'is', null);
    expect(limit).toHaveBeenCalledWith(ACTIVE_PLAN_LIMIT);
  });

  it('una fila con otra forma, o un fallo, es un error', async () => {
    eq.mockReturnValue({ not: () => ({ limit }) });
    reply = { data: [{ client_id: null, kind: 'diet' }], error: null };
    await expect(plansRepository.active()).rejects.toEqual(new AppError('unknown'));
    reply = { data: null, error: { code: '42501' } };
    await expect(plansRepository.active()).rejects.toMatchObject({ code: 'auth' });
  });
});

describe('plansRepository.list', () => {
  it('pide los planes de un cliente, del más reciente al más antiguo y con tope', async () => {
    const plans = await plansRepository.list('cli-1');

    expect(from).toHaveBeenCalledWith('plans');
    expect(select).toHaveBeenCalledWith(COLUMNS);
    expect(eq).toHaveBeenCalledWith('client_id', 'cli-1');
    expect(isNull).not.toHaveBeenCalled();
    expect(order).toHaveBeenCalledWith('updated_at', { ascending: false });
    expect(limit).toHaveBeenCalledWith(PLAN_LIST_LIMIT);
    expect(plans).toEqual([
      {
        id: 'plan-1',
        kind: 'diet',
        name: 'Definición',
        status: 'draft',
        clientId: 'cli-1',
        updatedAt: '2026-12-04T10:00:00Z',
      },
    ]);
  });

  it('con null pide las plantillas (sin cliente), no un cliente que no existe', async () => {
    reply = { data: [{ ...ROW, client_id: null }], error: null };

    const plans = await plansRepository.list(null);

    expect(isNull).toHaveBeenCalledWith('client_id', null);
    expect(eq).not.toHaveBeenCalled();
    expect(plans[0]?.clientId).toBeNull();
  });

  it('una lista vacía es una lista vacía', async () => {
    reply = { data: [], error: null };

    await expect(plansRepository.list('cli-1')).resolves.toEqual([]);
  });

  it('traduce el fallo del servidor a AppError, sin su mensaje', async () => {
    reply = { data: null, error: { code: '42501', message: 'row-level security: datos de Ana' } };

    const failure = await plansRepository.list('cli-1').catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(JSON.stringify(failure)).not.toContain('datos de Ana');
  });

  it('una respuesta con otra forma es un error, no datos a medias', async () => {
    reply = { data: [{ ...ROW, status: 'publicado' }], error: null };

    await expect(plansRepository.list('cli-1')).rejects.toBeInstanceOf(AppError);
  });
});

describe('plansRepository.create', () => {
  beforeEach(() => {
    reply = { data: ROW, error: null };
  });

  it('inserta un plan vacío de un cliente con su dueño, solo con las columnas permitidas', async () => {
    const plan = await plansRepository.create('pro-1', 'cli-1', {
      kind: 'diet',
      name: 'Definición',
    });

    expect(from).toHaveBeenCalledWith('plans');
    expect(insert).toHaveBeenCalledWith({
      professional_id: 'pro-1',
      client_id: 'cli-1',
      kind: 'diet',
      name: 'Definición',
    });
    expect(insertSelect).toHaveBeenCalledWith(COLUMNS);
    expect(plan).toMatchObject({ id: 'plan-1', status: 'draft', clientId: 'cli-1' });
  });

  it('nunca escribe el estado, la versión ni la publicación (los fijan las RPC)', async () => {
    await plansRepository.create('pro-1', 'cli-1', { kind: 'routine', name: 'Fuerza' });

    const written = insert.mock.calls[0]?.[0] as Record<string, unknown>;
    for (const column of ['status', 'version', 'published_at', 'id']) {
      expect(written).not.toHaveProperty(column);
    }
  });

  it('una plantilla se inserta con client_id nulo', async () => {
    reply = { data: { ...ROW, client_id: null }, error: null };

    const plan = await plansRepository.create('pro-1', null, { kind: 'routine', name: 'Fuerza' });

    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ client_id: null }));
    expect(plan.clientId).toBeNull();
  });

  it('si el servidor lo rechaza (RLS) lanza AppError', async () => {
    reply = { data: null, error: { code: '42501', message: 'nope' } };

    await expect(
      plansRepository.create('pro-1', 'ajeno', { kind: 'diet', name: 'X' }),
    ).rejects.toBeInstanceOf(AppError);
  });

  it('una respuesta con otra forma es un error', async () => {
    reply = { data: { id: 'plan-1' }, error: null };

    await expect(
      plansRepository.create('pro-1', 'cli-1', { kind: 'diet', name: 'X' }),
    ).rejects.toBeInstanceOf(AppError);
  });
});

describe('plansRepository.saveAsTemplate (T4.15)', () => {
  beforeEach(() => {
    reply = { data: 'tpl-1', error: null };
  });

  it('llama a la RPC con el plan y el nombre, y devuelve el id de la plantilla', async () => {
    const id = await plansRepository.saveAsTemplate('plan-1', 'Definición base');

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('save_as_template', {
      p_plan_id: 'plan-1',
      p_name: 'Definición base',
    });
    expect(id).toBe('tpl-1');
    expect(from).not.toHaveBeenCalled();
  });

  it('traduce el `forbidden` de la RPC (plan ajeno, inexistente o sin vínculo) a AppError', async () => {
    reply = { data: null, error: { code: '42501', message: 'forbidden' } };

    const failure = await plansRepository
      .saveAsTemplate('plan-1', 'X')
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'forbidden' });
  });

  it('una respuesta que no es un id es un error, no una plantilla a medias', async () => {
    for (const data of [null, '', 7, { id: 'tpl-1' }]) {
      reply = { data, error: null };
      await expect(plansRepository.saveAsTemplate('plan-1', 'X')).rejects.toBeInstanceOf(AppError);
    }
  });
});

describe('plansRepository.assignTemplate (T4.16)', () => {
  beforeEach(() => {
    reply = { data: 'plan-9', error: null };
  });

  it('llama a la RPC con la plantilla, el cliente y el día, y devuelve el id del plan nuevo', async () => {
    const id = await plansRepository.assignTemplate('tpl-1', 'cli-1', '2026-12-15');

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('assign_template', {
      p_template_id: 'tpl-1',
      p_client_id: 'cli-1',
      p_starts_on: '2026-12-15',
    });
    expect(id).toBe('plan-9');
    expect(from).not.toHaveBeenCalled();
  });

  it('sin fecha no manda el parámetro (la RPC lo declara con `default null`)', async () => {
    await plansRepository.assignTemplate('tpl-1', 'cli-1', null);

    const args = rpc.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(args).toEqual({ p_template_id: 'tpl-1', p_client_id: 'cli-1' });
    expect(args).not.toHaveProperty('p_starts_on');
  });

  it('traduce el `not_linked` de la RPC (el cliente ya no está vinculado) a AppError', async () => {
    reply = { data: null, error: { code: '42501', message: 'not_linked' } };

    const failure = await plansRepository
      .assignTemplate('tpl-1', 'cli-1', null)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'not_linked' });
  });

  it('traduce el `forbidden` de la RPC (plantilla ajena o inexistente) a AppError', async () => {
    reply = { data: null, error: { code: '42501', message: 'forbidden' } };

    await expect(plansRepository.assignTemplate('tpl-1', 'cli-1', null)).rejects.toMatchObject({
      code: 'forbidden',
    });
  });

  it('una respuesta que no es un id es un error, no un plan a medias', async () => {
    for (const data of [null, '', 7, { id: 'plan-9' }]) {
      reply = { data, error: null };
      await expect(plansRepository.assignTemplate('tpl-1', 'cli-1', null)).rejects.toBeInstanceOf(
        AppError,
      );
    }
  });
});

describe.each([
  ['publish', 'publish_plan'],
  ['archive', 'archive_plan'],
] as const)('plansRepository.%s (T4.17)', (method, rpcName) => {
  const ACTIVE_ROW = { ...ROW, status: 'active' };

  beforeEach(() => {
    reply = { data: ACTIVE_ROW, error: null };
  });

  it('llama a la RPC con el plan y devuelve el plan como queda', async () => {
    const plan = await plansRepository[method]('plan-1');

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith(rpcName, { p_plan_id: 'plan-1' });
    expect(plan).toEqual({
      id: 'plan-1',
      kind: 'diet',
      name: 'Definición',
      status: 'active',
      clientId: 'cli-1',
      updatedAt: '2026-12-04T10:00:00Z',
    });
    expect(from).not.toHaveBeenCalled();
  });

  it('ignora las columnas de la fila que la app no lee (la RPC devuelve la fila entera)', async () => {
    reply = {
      data: { ...ACTIVE_ROW, version: 2, published_at: '2026-12-04T09:00:00Z' },
      error: null,
    };

    await expect(plansRepository[method]('plan-1')).resolves.toMatchObject({ id: 'plan-1' });
  });

  it.each([
    ['42501', 'forbidden'],
    ['42501', 'not_linked'],
    ['P0001', 'invalid_plan_state'],
    ['P0001', 'plan_empty'],
    ['23505', 'conflict'],
  ] as const)(
    'traduce el `%s` · «%s» de la RPC a su código, sin el mensaje del servidor',
    async (code, message) => {
      reply = { data: null, error: { code, message } };

      const failure = await plansRepository[method]('plan-1').catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(AppError);
      expect(failure).toMatchObject({ code: message });
    },
  );

  it('una respuesta que no es un plan es un error, no un plan a medias', async () => {
    for (const data of [null, '', 7, { id: 'plan-1' }, { ...ACTIVE_ROW, status: 'borrado' }]) {
      reply = { data, error: null };
      await expect(plansRepository[method]('plan-1')).rejects.toMatchObject({ code: 'unknown' });
    }
  });
});
