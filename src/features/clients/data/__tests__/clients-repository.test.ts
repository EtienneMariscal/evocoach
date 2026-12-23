import { AppError } from '@/core/errors';
import { getSupabase } from '@/core/supabase';

import { CLIENT_LIST_LIMIT, clientsRepository } from '../clients-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));

const mockGetSupabase = jest.mocked(getSupabase);

type Reply = { data: unknown; error: { code?: string; message?: string; details?: string } | null };

let reply: Reply;
let from: jest.Mock;
let select: jest.Mock;
let eq: jest.Mock;
let order: jest.Mock;
let limit: jest.Mock;

const ROW = {
  id: 'link-1',
  client_id: 'cli-1',
  started_at: '2026-12-01T10:00:00+00:00',
  profiles: { full_name: 'Ana Pérez' },
};

beforeEach(() => {
  reply = { data: [ROW], error: null };
  limit = jest.fn(() => Promise.resolve(reply));
  order = jest.fn(() => ({ limit }));
  eq = jest.fn(() => ({ order }));
  select = jest.fn(() => ({ eq }));
  from = jest.fn(() => ({ select }));
  mockGetSupabase
    .mockReset()
    .mockReturnValue({ from } as unknown as ReturnType<typeof getSupabase>);
});

const LEAKY_ERROR = {
  code: '23514',
  message: 'new row for relation "client_links" violates check constraint (Ana Pérez)',
  details: 'Failing row contains (Ana Pérez)',
};

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Se esperaba un rechazo y la promesa se resolvió.');
}

describe('clientsRepository.list', () => {
  it('pide los vínculos activos con el nombre del cliente, los más recientes primero y con tope', async () => {
    await clientsRepository.list();

    expect(from).toHaveBeenCalledWith('client_links');
    expect(select).toHaveBeenCalledWith(
      'id, client_id, started_at, profiles!client_links_client_fkey!inner(full_name)',
    );
    expect(eq).toHaveBeenCalledWith('status', 'active');
    expect(order).toHaveBeenCalledWith('started_at', { ascending: false });
    expect(limit).toHaveBeenCalledWith(CLIENT_LIST_LIMIT);
  });

  it('devuelve un resumen por vínculo', async () => {
    await expect(clientsRepository.list()).resolves.toEqual([
      {
        linkId: 'link-1',
        clientId: 'cli-1',
        fullName: 'Ana Pérez',
        startedAt: '2026-12-01T10:00:00+00:00',
      },
    ]);
  });

  it('un perfil sin nombre, o que no se ve, llega con fullName nulo', async () => {
    reply = {
      data: [
        { ...ROW, id: 'a', profiles: { full_name: null } },
        { ...ROW, id: 'b', profiles: null },
      ],
      error: null,
    };

    const clients = await clientsRepository.list();

    expect(clients.map((c) => c.fullName)).toEqual([null, null]);
  });

  it('sin clientes devuelve una lista vacía', async () => {
    reply = { data: [], error: null };

    await expect(clientsRepository.list()).resolves.toEqual([]);
  });

  it('una fila con una forma inesperada es un AppError «unknown», no una lista a medias', async () => {
    reply = { data: [ROW, { id: 'solo-el-id' }], error: null };

    const error = await rejection(clientsRepository.list());

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'unknown' });
  });

  it('un fallo del servidor es un AppError con el código del catálogo y sin su mensaje', async () => {
    reply = { data: null, error: LEAKY_ERROR };

    const error = await rejection(clientsRepository.list());

    expect(error).toBeInstanceOf(AppError);
    expect(JSON.stringify(error)).not.toContain('Ana');
    expect((error as AppError).message).not.toContain('Ana');
  });

  it('sin red es un AppError «network»', async () => {
    limit.mockRejectedValueOnce(new TypeError('Network request failed'));

    await expect(rejection(clientsRepository.list())).resolves.toMatchObject({ code: 'network' });
  });
});

describe('clientsRepository.get', () => {
  let eqClient: jest.Mock;
  let eqStatus: jest.Mock;
  let maybeSingle: jest.Mock;

  beforeEach(() => {
    reply = { data: ROW, error: null };
    maybeSingle = jest.fn(() => Promise.resolve(reply));
    eqStatus = jest.fn(() => ({ maybeSingle }));
    eqClient = jest.fn(() => ({ eq: eqStatus }));
    select = jest.fn(() => ({ eq: eqClient }));
    from = jest.fn(() => ({ select }));
    mockGetSupabase
      .mockReset()
      .mockReturnValue({ from } as unknown as ReturnType<typeof getSupabase>);
  });

  it('pide el vínculo ACTIVO de esa cuenta de cliente (no por el id del vínculo)', async () => {
    await clientsRepository.get('cli-1');

    expect(from).toHaveBeenCalledWith('client_links');
    expect(select).toHaveBeenCalledWith(
      'id, client_id, started_at, profiles!client_links_client_fkey!inner(full_name)',
    );
    expect(eqClient).toHaveBeenCalledWith('client_id', 'cli-1');
    expect(eqStatus).toHaveBeenCalledWith('status', 'active');
  });

  it('devuelve el cliente con el nombre, el id de su cuenta y el de su vínculo', async () => {
    await expect(clientsRepository.get('cli-1')).resolves.toEqual({
      linkId: 'link-1',
      clientId: 'cli-1',
      fullName: 'Ana Pérez',
      startedAt: '2026-12-01T10:00:00+00:00',
    });
  });

  it('un perfil sin nombre o que no se ve llega con nombre nulo', async () => {
    reply = { data: { ...ROW, profiles: null }, error: null };

    await expect(clientsRepository.get('cli-1')).resolves.toMatchObject({ fullName: null });
  });

  it('si no hay vínculo activo (no existe, terminó o es de otro profesional) devuelve null', async () => {
    reply = { data: null, error: null };

    await expect(clientsRepository.get('nadie')).resolves.toBeNull();
  });

  it('una forma inesperada es un AppError «unknown»', async () => {
    reply = { data: { id: 'solo-el-id' }, error: null };

    await expect(rejection(clientsRepository.get('cli-1'))).resolves.toMatchObject({
      code: 'unknown',
    });
  });

  it('un fallo es un AppError sin el mensaje del servidor', async () => {
    reply = { data: null, error: LEAKY_ERROR };

    const error = await rejection(clientsRepository.get('cli-1'));

    expect(error).toBeInstanceOf(AppError);
    expect(JSON.stringify(error)).not.toContain('Ana');
  });

  it('sin red es un AppError «network»', async () => {
    maybeSingle.mockRejectedValueOnce(new TypeError('Network request failed'));

    await expect(rejection(clientsRepository.get('cli-1'))).resolves.toMatchObject({
      code: 'network',
    });
  });
});
