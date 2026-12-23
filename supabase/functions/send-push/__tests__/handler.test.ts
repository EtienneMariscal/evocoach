import type { ReceiptsOutcome, SendOutcome } from '../expo';
import {
  CLAIM_NOTIFICATIONS,
  CLAIM_RECEIPTS,
  chunkByNotification,
  createSendPushHandler,
  sameSecret,
  SECRET_HEADER,
  type ClaimedMessage,
  type SendPushDeps,
} from '../handler';

// Un secreto inventado, sin forma de clave y de poca entropía a propósito: el escáner de secretos del CI marca las dos cosas.
const SECRET = 'prueba-prueba-prueba';
const TICKET = '11111111-2222-4333-8444-555555555555';

const row = (notification: string, device: string): ClaimedMessage => ({
  notificationId: notification,
  kind: 'checkin_due',
  tokenId: `token-${device}`,
  expoToken: `ExponentPushToken[${device.padEnd(12, 'x')}]`,
});

function makeDeps(overrides: Partial<SendPushDeps> = {}) {
  return {
    secret: SECRET,
    claimMessages: jest.fn(async () => [row('n1', 'a'), row('n1', 'b')]),
    recordResults: jest.fn(async () => undefined),
    claimReceipts: jest.fn(async () => [] as string[]),
    recordReceipts: jest.fn(async () => undefined),
    send: jest.fn(async (): Promise<SendOutcome> => ({
      ok: true,
      tickets: [
        { ok: true, ticketId: TICKET },
        { ok: false, error: 'DeviceNotRegistered' },
      ],
    })),
    receipts: jest.fn(async (): Promise<ReceiptsOutcome> => ({ ok: true, receipts: [] })),
    log: jest.fn(),
    ...overrides,
  };
}

function request(options: { method?: string; secret?: string | null } = {}): Request {
  const headers: Record<string, string> = {};
  if (options.secret !== null) {
    headers[SECRET_HEADER] = options.secret ?? SECRET;
  }
  const method = options.method ?? 'POST';
  return new Request('http://localhost/functions/v1/send-push', {
    method,
    headers,
    ...(method === 'POST' ? { body: '{}' } : {}),
  });
}

async function call(deps: SendPushDeps, options: { method?: string; secret?: string | null } = {}) {
  const response = await createSendPushHandler(deps)(request(options));
  return { status: response.status, body: (await response.json()) as unknown, response };
}

describe('quién puede llamarla', () => {
  it('solo por POST', async () => {
    const deps = makeDeps();

    const { status } = await call(deps, { method: 'GET' });

    expect(status).toBe(405);
    expect(deps.claimMessages).not.toHaveBeenCalled();
  });

  it('sin el secreto configurado no hace nada (500), y lo registra', async () => {
    const deps = makeDeps({ secret: undefined });

    const { status, body } = await call(deps);

    expect(status).toBe(500);
    expect(body).toEqual({ error: { code: 'server' } });
    expect(deps.claimMessages).not.toHaveBeenCalled();
    expect(deps.log).toHaveBeenCalledWith('send_push.not_configured', { code: 'server' });
  });

  it('la cabecera del secreto es la que manda el job (migración 032)', () => {
    expect(SECRET_HEADER).toBe('x-send-push-secret');
  });

  it.each([null, '', 'otro', `${SECRET}x`, SECRET.slice(0, -1), SECRET.toUpperCase()])(
    'con la cabecera %p responde 401 y no toca la cola',
    async (secret) => {
      const deps = makeDeps();

      const { status, body } = await call(deps, { secret });

      expect(status).toBe(401);
      expect(body).toEqual({ error: { code: 'auth' } });
      expect(deps.claimMessages).not.toHaveBeenCalled();
      expect(deps.claimReceipts).not.toHaveBeenCalled();
    },
  );
});

describe('sameSecret', () => {
  it('es verdadero solo con el mismo texto', () => {
    expect(sameSecret('abc', 'abc')).toBe(true);
    expect(sameSecret('abd', 'abc')).toBe(false);
    expect(sameSecret('ab', 'abc')).toBe(false);
    expect(sameSecret('abcd', 'abc')).toBe(false);
    expect(sameSecret('', 'abc')).toBe(false);
    expect(sameSecret('ñandú', 'ñandú')).toBe(true);
  });
});

describe('enviar', () => {
  it('reclama un lote, manda un mensaje por dispositivo y anota cada resultado', async () => {
    const deps = makeDeps();

    const { status, body } = await call(deps);

    expect(status).toBe(200);
    expect(body).toEqual({ sent: 1, failed: 1, receipts: 0 });
    expect(deps.claimMessages).toHaveBeenCalledWith(CLAIM_NOTIFICATIONS);
    expect(deps.send).toHaveBeenCalledWith([
      expect.objectContaining({ to: 'ExponentPushToken[axxxxxxxxxxx]' }),
      expect.objectContaining({ to: 'ExponentPushToken[bxxxxxxxxxxx]' }),
    ]);
    expect(deps.recordResults).toHaveBeenCalledWith([
      { notification_id: 'n1', token_id: 'token-a', ok: true, ticket_id: TICKET, error: null },
      {
        notification_id: 'n1',
        token_id: 'token-b',
        ok: false,
        ticket_id: null,
        error: 'DeviceNotRegistered',
      },
    ]);
  });

  it('sin nada que enviar no llama a Expo ni anota', async () => {
    const deps = makeDeps({ claimMessages: jest.fn(async () => []) });

    await call(deps);

    expect(deps.send).not.toHaveBeenCalled();
    expect(deps.recordResults).not.toHaveBeenCalled();
  });

  it('un ticket que falta cuenta como fallo «Unknown»', async () => {
    const deps = makeDeps({
      send: jest.fn(async (): Promise<SendOutcome> => ({
        ok: true,
        tickets: [{ ok: true, ticketId: null }],
      })),
    });

    await call(deps);

    expect(deps.recordResults).toHaveBeenCalledWith([
      { notification_id: 'n1', token_id: 'token-a', ok: true, ticket_id: null, error: null },
      { notification_id: 'n1', token_id: 'token-b', ok: false, ticket_id: null, error: 'Unknown' },
    ]);
  });

  it('una petición que falla entera no se anota (el reclamo vence y se reintenta) y se registra sin datos', async () => {
    const deps = makeDeps({
      send: jest.fn(async (): Promise<SendOutcome> => ({ ok: false, code: 'http_503' })),
    });

    const { status, body } = await call(deps);

    expect(status).toBe(200);
    expect(body).toEqual({ sent: 0, failed: 0, receipts: 0 });
    expect(deps.recordResults).not.toHaveBeenCalled();
    expect(deps.log).toHaveBeenCalledWith('send_push.request_failed', {
      code: 'http_503',
      count: 2,
    });
  });

  it('una petición que falla no frena a las siguientes', async () => {
    const rows = Array.from({ length: 101 }, (_unused, index) => row(`n${index}`, `d${index}`));
    const send = jest
      .fn<Promise<SendOutcome>, [unknown[]]>()
      .mockResolvedValueOnce({ ok: false, code: 'network' })
      .mockImplementationOnce(async (messages) => ({
        ok: true,
        tickets: messages.map(() => ({ ok: true as const, ticketId: TICKET })),
      }));
    const deps = makeDeps({ claimMessages: jest.fn(async () => rows), send });

    const { body } = await call(deps);

    expect(send).toHaveBeenCalledTimes(2);
    expect(body).toEqual({ sent: 1, failed: 0, receipts: 0 });
  });

  describe('tokens de dos proyectos (cualquiera puede registrar uno ajeno)', () => {
    const MIXED = 'PUSH_TOO_MANY_EXPERIENCE_IDS';
    const ok = async (messages: unknown[]): Promise<SendOutcome> => ({
      ok: true,
      tickets: messages.map(() => ({ ok: true as const, ticketId: TICKET })),
    });

    it('se repite aviso por aviso y solo se pierde el del token ajeno', async () => {
      const rows = [row('n1', 'a'), row('n1', 'b'), row('n2', 'ajeno'), row('n3', 'd')];
      const send = jest
        .fn<Promise<SendOutcome>, [unknown[]]>()
        .mockResolvedValueOnce({ ok: false, code: MIXED })
        .mockImplementationOnce(ok)
        .mockResolvedValueOnce({ ok: false, code: MIXED })
        .mockImplementationOnce(ok);
      const deps = makeDeps({ claimMessages: jest.fn(async () => rows), send });

      const { body } = await call(deps);

      expect(send.mock.calls.map(([messages]) => messages.length)).toEqual([4, 2, 1, 1]);
      expect(body).toEqual({ sent: 3, failed: 0, receipts: 0 });
      expect(deps.recordResults).toHaveBeenCalledTimes(2);
      // Solo se anota el fallo del aviso afectado (no el del lote entero, que se ha repetido).
      expect(deps.log).toHaveBeenCalledTimes(1);
      expect(deps.log).toHaveBeenCalledWith('send_push.request_failed', { code: MIXED, count: 1 });
    });

    it('con dos avisos ya se repite cada uno por separado', async () => {
      const rows = [row('n1', 'a'), row('n2', 'b')];
      const send = jest
        .fn<Promise<SendOutcome>, [unknown[]]>()
        .mockResolvedValueOnce({ ok: false, code: MIXED })
        .mockImplementation(ok);
      const deps = makeDeps({ claimMessages: jest.fn(async () => rows), send });

      await call(deps);

      expect(send.mock.calls.map(([messages]) => messages.length)).toEqual([2, 1, 1]);
    });

    it('con un solo aviso no se repite', async () => {
      const send = jest.fn(async (): Promise<SendOutcome> => ({ ok: false, code: MIXED }));
      const deps = makeDeps({ send });

      await call(deps);

      expect(send).toHaveBeenCalledTimes(1);
      expect(deps.log).toHaveBeenCalledWith('send_push.request_failed', { code: MIXED, count: 2 });
    });

    it('otros errores de la petición no se trocean', async () => {
      const rows = [row('n1', 'a'), row('n2', 'b')];
      const send = jest.fn(async (): Promise<SendOutcome> => ({ ok: false, code: 'http_503' }));
      const deps = makeDeps({ claimMessages: jest.fn(async () => rows), send });

      await call(deps);

      expect(send).toHaveBeenCalledTimes(1);
    });
  });

  it('manda en varias peticiones y anota cada una: un fallo en la segunda no pierde la primera', async () => {
    const rows = Array.from({ length: 101 }, (_unused, index) => row(`n${index}`, `d${index}`));
    const send = jest
      .fn<Promise<SendOutcome>, [unknown[]]>()
      .mockImplementationOnce(async (messages) => ({
        ok: true,
        tickets: messages.map(() => ({ ok: true as const, ticketId: TICKET })),
      }))
      .mockResolvedValueOnce({ ok: false, code: 'network' });
    const deps = makeDeps({ claimMessages: jest.fn(async () => rows), send });

    const { body } = await call(deps);

    expect(send.mock.calls.map(([messages]) => messages.length)).toEqual([100, 1]);
    expect(deps.recordResults).toHaveBeenCalledTimes(1);
    expect(body).toEqual({ sent: 100, failed: 0, receipts: 0 });
  });
});

describe('chunkByNotification', () => {
  const rows = (spec: [string, number][]) =>
    spec.flatMap(([id, devices]) =>
      Array.from({ length: devices }, (_u, i) => row(id, `${id}-${i}`)),
    );
  const sizes = (chunks: ClaimedMessage[][]) => chunks.map((chunk) => chunk.length);

  it('sin filas no hay peticiones', () => {
    expect(chunkByNotification([])).toEqual([]);
  });

  it('agrupa los dispositivos de un aviso aunque lleguen salteados', () => {
    const chunks = chunkByNotification([row('a', '1'), row('b', '2'), row('a', '3')], 2);

    expect(chunks.map((chunk) => chunk.map((r) => r.notificationId))).toEqual([['a', 'a'], ['b']]);
  });

  it('llena hasta el tope justo y no parte un aviso', () => {
    expect(
      sizes(
        chunkByNotification(
          rows([
            ['a', 2],
            ['b', 2],
          ]),
          4,
        ),
      ),
    ).toEqual([4]);
    expect(
      sizes(
        chunkByNotification(
          rows([
            ['a', 3],
            ['b', 2],
          ]),
          4,
        ),
      ),
    ).toEqual([3, 2]);
    expect(
      sizes(
        chunkByNotification(
          rows([
            ['a', 1],
            ['b', 1],
            ['c', 1],
          ]),
          2,
        ),
      ),
    ).toEqual([2, 1]);
  });

  it('un aviso que ya pasa del tope él solo no deja una petición vacía delante', () => {
    expect(sizes(chunkByNotification(rows([['b', 3]]), 2))).toEqual([3]);
  });

  it('por defecto el tope es de 100 mensajes', () => {
    const spec = Array.from({ length: 11 }, (_u, i): [string, number] => [`n${i}`, 10]);

    expect(sizes(chunkByNotification(rows(spec)))).toEqual([100, 10]);
  });

  it('un aviso con más dispositivos que el tope va en su propia petición (no se pierde)', () => {
    expect(
      sizes(
        chunkByNotification(
          rows([
            ['a', 1],
            ['b', 3],
          ]),
          2,
        ),
      ),
    ).toEqual([1, 3]);
  });
});

describe('recibos', () => {
  const ids = [TICKET, 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'];
  const withReceipts = (receipts: ReceiptsOutcome, overrides: Partial<SendPushDeps> = {}) =>
    makeDeps({
      claimMessages: jest.fn(async () => []),
      claimReceipts: jest.fn(async () => ids),
      receipts: jest.fn(async () => receipts),
      ...overrides,
    });

  it('pide los pendientes y anota los que ya tienen resultado', async () => {
    const deps = withReceipts({
      ok: true,
      receipts: [
        { ticketId: ids[0]!, error: null },
        { ticketId: ids[1]!, error: 'DeviceNotRegistered' },
      ],
    });

    const { body } = await call(deps);

    expect(deps.claimReceipts).toHaveBeenCalledWith(CLAIM_RECEIPTS);
    expect(deps.receipts).toHaveBeenCalledWith(ids);
    expect(deps.recordReceipts).toHaveBeenCalledWith([
      { ticket_id: ids[0], error: null },
      { ticket_id: ids[1], error: 'DeviceNotRegistered' },
    ]);
    expect(body).toEqual({ sent: 0, failed: 0, receipts: 2 });
    expect(deps.log).not.toHaveBeenCalledWith('send_push.configuration_error', expect.anything());
  });

  it('sin pendientes no pregunta a Expo', async () => {
    const deps = makeDeps({ claimMessages: jest.fn(async () => []) });

    await call(deps);

    expect(deps.receipts).not.toHaveBeenCalled();
  });

  it('sin ningún recibo todavía no anota nada', async () => {
    const deps = withReceipts({ ok: true, receipts: [] });

    await call(deps);

    expect(deps.recordReceipts).not.toHaveBeenCalled();
  });

  it('un fallo al pedirlos no anota y se registra', async () => {
    const deps = withReceipts({ ok: false, code: 'http_500' });

    const { status } = await call(deps);

    expect(status).toBe(200);
    expect(deps.recordReceipts).not.toHaveBeenCalled();
    expect(deps.log).toHaveBeenCalledWith('send_push.receipts_failed', {
      code: 'http_500',
      count: 2,
    });
  });

  it('uno solo también se registra', async () => {
    const deps = withReceipts({
      ok: true,
      receipts: [{ ticketId: ids[0]!, error: 'InvalidCredentials' }],
    });

    await call(deps);

    expect(deps.log).toHaveBeenCalledWith('send_push.configuration_error', {
      code: 'InvalidCredentials',
      count: 1,
    });
  });

  it.each(['InvalidCredentials', 'MismatchSenderId', 'InvalidProviderToken'])(
    'un error de configuración (%s) se registra con su cuenta',
    async (code) => {
      const deps = withReceipts({
        ok: true,
        receipts: [
          { ticketId: ids[0]!, error: code },
          { ticketId: ids[1]!, error: code },
        ],
      });

      await call(deps);

      expect(deps.log).toHaveBeenCalledWith('send_push.configuration_error', { code, count: 2 });
    },
  );
});

describe('cuando algo se rompe', () => {
  it('si falla el envío, los recibos se piden igual; responde 500 sin el error', async () => {
    const deps = makeDeps({
      claimMessages: jest.fn(async () => {
        throw new Error('fila con ExponentPushToken[secreto]');
      }),
      claimReceipts: jest.fn(async () => []),
    });

    const { status, body } = await call(deps);

    expect(status).toBe(500);
    expect(body).toEqual({ error: { code: 'server' } });
    expect(deps.claimReceipts).toHaveBeenCalled();
    expect(deps.log).toHaveBeenCalledWith('send_push.send_crashed', { code: 'server' });
    expect(JSON.stringify((deps.log as jest.Mock).mock.calls)).not.toContain('secreto');
  });

  it('y si fallan los recibos, el envío ya estaba hecho', async () => {
    const deps = makeDeps({
      claimReceipts: jest.fn(async () => {
        throw new Error('x');
      }),
    });

    const { status } = await call(deps);

    expect(status).toBe(500);
    expect(deps.recordResults).toHaveBeenCalledTimes(1);
    expect(deps.log).toHaveBeenCalledWith('send_push.receipts_crashed', { code: 'server' });
  });

  it('la respuesta no se guarda en ningún intermediario', async () => {
    const { response } = await call(makeDeps());

    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Content-Type')).toBe('application/json');
  });
});
