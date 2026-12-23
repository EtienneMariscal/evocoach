import { errorCode, fetchReceipts, sendMessages, type ExpoConfig } from '../expo';
import { toExpoMessage } from '../messages';

const CONFIG: ExpoConfig = { baseUrl: 'https://exp.host' };
const TICKET = '11111111-2222-4333-8444-555555555555';
const OTHER_TICKET = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';

const message = (token: string) =>
  toExpoMessage({ notificationId: 'n-1', kind: 'checkin_due', expoToken: token });
const MESSAGES = [
  message('ExponentPushToken[aaaaaaaaaaaa]'),
  message('ExponentPushToken[bbbbbbbbbbbb]'),
];

/** Un `fetch` que responde con ese cuerpo y estado, y anota lo que se le pidió. */
function fakeFetch(body: unknown, status = 200) {
  return jest.fn<Promise<Response>, [string, RequestInit]>(
    async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }),
  );
}

const asFetch = (mock: jest.Mock) => mock as unknown as typeof fetch;

describe('errorCode', () => {
  it('deja pasar los códigos del proveedor', () => {
    expect(errorCode('DeviceNotRegistered')).toBe('DeviceNotRegistered');
    expect(errorCode('Message_Too_Big2')).toBe('Message_Too_Big2');
  });

  it.each([
    'con espacios',
    'ExponentPushToken[abc]',
    '2numeros',
    '',
    'a'.repeat(65),
    7,
    null,
    undefined,
  ])('lo demás (%p), que podría llevar el token, es «Unknown»', (value) => {
    expect(errorCode(value)).toBe('Unknown');
  });
});

describe('sendMessages', () => {
  it('manda los mensajes a la API de Expo, en JSON y con un plazo', async () => {
    const fetchMock = fakeFetch({
      data: [
        { status: 'ok', id: TICKET },
        { status: 'ok', id: OTHER_TICKET },
      ],
    });

    await sendMessages(asFetch(fetchMock), CONFIG, MESSAGES);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://exp.host/--/api/v2/push/send');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({
      Accept: 'application/json',
      'Accept-Encoding': 'gzip, deflate',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(init.body as string)).toEqual(MESSAGES);
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('con token de acceso (seguridad reforzada) lo manda', async () => {
    const fetchMock = fakeFetch({ data: [{ status: 'ok', id: TICKET }] });

    await sendMessages(asFetch(fetchMock), { ...CONFIG, accessToken: 'abc' }, MESSAGES.slice(0, 1));

    expect((fetchMock.mock.calls[0]![1].headers as Record<string, string>)['Authorization']).toBe(
      'Bearer abc',
    );
  });

  it('devuelve un ticket por mensaje, en el mismo orden, con el código de cada error', async () => {
    const fetchMock = fakeFetch({
      data: [
        { status: 'error', message: 'token muerto', details: { error: 'DeviceNotRegistered' } },
        { status: 'ok', id: TICKET },
      ],
    });

    await expect(sendMessages(asFetch(fetchMock), CONFIG, MESSAGES)).resolves.toEqual({
      ok: true,
      tickets: [
        { ok: false, error: 'DeviceNotRegistered' },
        { ok: true, ticketId: TICKET },
      ],
    });
  });

  it('un ticket sin código es «Unknown» y un id que no es un UUID no sirve para pedir su recibo', async () => {
    const fetchMock = fakeFetch({
      data: [
        { status: 'error', message: 'x' },
        { status: 'ok', id: 'abc' },
      ],
    });

    await expect(sendMessages(asFetch(fetchMock), CONFIG, MESSAGES)).resolves.toEqual({
      ok: true,
      tickets: [
        { ok: false, error: 'Unknown' },
        { ok: true, ticketId: null },
      ],
    });
  });

  it.each([
    ['tickets de menos', { data: [{ status: 'ok', id: TICKET }] }, 'bad_response'],
    ['sin data', {}, 'bad_response'],
    ['un cuerpo que no es JSON', 'vaya', 'bad_response'],
    [
      'un ticket con forma rara',
      { data: [{ status: 'otra' }, { status: 'ok', id: TICKET }] },
      'bad_response',
    ],
    [
      'un fallo de la petición entera',
      { errors: [{ code: 'PUSH_TOO_MANY_EXPERIENCE_IDS' }] },
      'PUSH_TOO_MANY_EXPERIENCE_IDS',
    ],
  ])('%s no se da por bueno', async (_name, body, code) => {
    await expect(sendMessages(asFetch(fakeFetch(body)), CONFIG, MESSAGES)).resolves.toEqual({
      ok: false,
      code,
    });
  });

  it.each([
    [429, { errors: [{ code: 'TOO_MANY_REQUESTS' }] }, 'TOO_MANY_REQUESTS'],
    [500, 'fallo', 'http_500'],
    [401, { errors: [{ code: 'UNAUTHORIZED' }] }, 'UNAUTHORIZED'],
    [400, { errors: [{ code: 'con espacios y datos' }] }, 'http_400'],
  ])('un estado %d es un fallo con su código', async (status, body, code) => {
    await expect(sendMessages(asFetch(fakeFetch(body, status)), CONFIG, MESSAGES)).resolves.toEqual(
      {
        ok: false,
        code,
      },
    );
  });

  it('sin red (o pasado el plazo) es «network», sin el error', async () => {
    const fetchMock = jest.fn(() => Promise.reject(new Error('token ExponentPushToken[aaaa]')));

    await expect(sendMessages(asFetch(fetchMock), CONFIG, MESSAGES)).resolves.toEqual({
      ok: false,
      code: 'network',
    });
  });
});

describe('fetchReceipts', () => {
  it('pide los recibos por sus ids', async () => {
    const fetchMock = fakeFetch({ data: {} });

    await fetchReceipts(asFetch(fetchMock), CONFIG, [TICKET, OTHER_TICKET]);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://exp.host/--/api/v2/push/getReceipts');
    expect(JSON.parse(init.body as string)).toEqual({ ids: [TICKET, OTHER_TICKET] });
  });

  it('solo devuelve los que tienen recibo, con nulo si se entregó', async () => {
    const fetchMock = fakeFetch({
      data: {
        [TICKET]: { status: 'ok' },
        [OTHER_TICKET]: { status: 'error', details: { error: 'MessageTooBig' } },
        'otro-que-no-pedimos': { status: 'ok' },
      },
    });
    const missing = '99999999-9999-4999-8999-999999999999';

    await expect(
      fetchReceipts(asFetch(fetchMock), CONFIG, [TICKET, OTHER_TICKET, missing]),
    ).resolves.toEqual({
      ok: true,
      receipts: [
        { ticketId: TICKET, error: null },
        { ticketId: OTHER_TICKET, error: 'MessageTooBig' },
      ],
    });
  });

  it('un recibo de error sin código es «Unknown»', async () => {
    const fetchMock = fakeFetch({ data: { [TICKET]: { status: 'error' } } });

    await expect(fetchReceipts(asFetch(fetchMock), CONFIG, [TICKET])).resolves.toEqual({
      ok: true,
      receipts: [{ ticketId: TICKET, error: 'Unknown' }],
    });
  });

  it.each([
    ['sin data', {}],
    ['una forma rara', { data: { [TICKET]: { status: 'quizá' } } }],
  ])('%s es «bad_response»', async (_name, body) => {
    await expect(fetchReceipts(asFetch(fakeFetch(body)), CONFIG, [TICKET])).resolves.toEqual({
      ok: false,
      code: 'bad_response',
    });
  });

  it('un fallo del servidor conserva su código', async () => {
    await expect(
      fetchReceipts(
        asFetch(fakeFetch({ errors: [{ code: 'PUSH_TOO_MANY_RECEIPTS' }] }, 400)),
        CONFIG,
        [TICKET],
      ),
    ).resolves.toEqual({ ok: false, code: 'PUSH_TOO_MANY_RECEIPTS' });
  });
});
