import {
  PHOTO_ACCESS_ERROR_CODES,
  photoAccessErrorSchema,
  photoAccessResponseSchema,
} from '@contracts/photo-access';

import { mapAuthorizeFailure, mapSignFailure } from '../errors';
import {
  bearerToken,
  createPhotoAccessHandler,
  type AuthorizeResult,
  type PhotoAccessDeps,
  type SignResult,
} from '../handler';

// Una sesión inventada, sin forma de JWT y de poca entropía a propósito: el escáner de secretos del CI marca las dos cosas.
const TOKEN = 'prueba-prueba-prueba';
const PHOTO_ID = '0193f3c6-5b9e-7c3a-8d4e-1f2a3b4c5d6e';
const CLIENT_ID = '44444444-4444-4444-8444-444444444444';
const PATH = `${CLIENT_ID}/${PHOTO_ID}.jpg`;
const URL_SIGNED = `https://abc.supabase.co/storage/v1/object/sign/progress-photos/${PATH}?token=firmado`;

type Mocked<K extends keyof PhotoAccessDeps> = jest.Mock<
  ReturnType<PhotoAccessDeps[K]>,
  Parameters<PhotoAccessDeps[K]>
>;

/** Las tres dependencias como simulacros; `authorize` y `sign` se pueden sustituir con otro `jest.fn`. */
function makeDeps(overrides: { authorize?: jest.Mock; sign?: jest.Mock } = {}) {
  const authorize: Mocked<'authorize'> =
    overrides.authorize ??
    jest.fn<Promise<AuthorizeResult>, [string, string]>(async () => ({ ok: true, path: PATH }));
  const sign: Mocked<'sign'> =
    overrides.sign ??
    jest.fn<Promise<SignResult>, [string, number]>(async () => ({ ok: true, url: URL_SIGNED }));
  const log: Mocked<'log'> = jest.fn();
  return { authorize, sign, log };
}

function request(options: {
  method?: string;
  authorization?: string | null;
  body?: unknown;
  rawBody?: string;
}): Request {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (options.authorization !== null) {
    headers['Authorization'] = options.authorization ?? `Bearer ${TOKEN}`;
  }
  const method = options.method ?? 'POST';
  // `body: null` es un cuerpo nulo de verdad, no «el de por defecto».
  const payload = 'body' in options ? options.body : { photoId: PHOTO_ID };
  const body =
    method === 'GET' || method === 'HEAD'
      ? undefined
      : (options.rawBody ?? JSON.stringify(payload));
  return new Request('http://localhost/functions/v1/photo-access', { method, headers, body });
}

async function run(deps: PhotoAccessDeps, req: Request) {
  const response = await createPhotoAccessHandler(deps)(req);
  const text = await response.text();
  return { response, text, json: JSON.parse(text) as unknown };
}

describe('photo-access · petición correcta', () => {
  it('firma la ruta que devuelve la base de datos y responde con la URL y su vida', async () => {
    const deps = makeDeps();
    const { response, json } = await run(deps, request({}));

    expect(response.status).toBe(200);
    expect(photoAccessResponseSchema.parse(json)).toEqual({
      url: URL_SIGNED,
      expiresInSeconds: 60,
    });
    expect(deps.authorize).toHaveBeenCalledTimes(1);
    expect(deps.authorize).toHaveBeenCalledWith(TOKEN, PHOTO_ID);
    expect(deps.sign).toHaveBeenCalledTimes(1);
    expect(deps.sign).toHaveBeenCalledWith(PATH, 60);
  });

  it('la URL se firma por 60 segundos y esa vida es la que se anuncia', async () => {
    const deps = makeDeps();
    const { json } = await run(deps, request({}));
    expect(deps.sign.mock.calls[0]?.[1]).toBe(60);
    expect((json as { expiresInSeconds: number }).expiresInSeconds).toBe(60);
  });

  it('nada la guarda: Cache-Control: no-store y JSON', async () => {
    const { response } = await run(makeDeps(), request({}));
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Content-Type')).toBe('application/json');
  });

  it('una ruta que mande quien llama no llega a ninguna parte: solo viaja el id de la foto', async () => {
    const deps = makeDeps();
    await run(
      deps,
      request({
        body: {
          photoId: PHOTO_ID,
          storagePath: 'otro-cliente/otra-foto.jpg',
          path: '../../exports/x.zip',
          bucket: 'exports',
        },
      }),
    );
    expect(deps.authorize).toHaveBeenCalledWith(TOKEN, PHOTO_ID);
    expect(deps.sign).toHaveBeenCalledWith(PATH, 60);
    expect(JSON.stringify(deps.authorize.mock.calls)).not.toContain('otro-cliente');
  });

  it('no escribe nada en el registro de la función cuando todo va bien', async () => {
    const deps = makeDeps();
    await run(deps, request({}));
    expect(deps.log).not.toHaveBeenCalled();
  });
});

describe('photo-access · lo que se rechaza antes de tocar nada', () => {
  async function expectRejected(req: Request, status: number, code: string) {
    const deps = makeDeps();
    const { response, json } = await run(deps, req);
    expect(response.status).toBe(status);
    expect(photoAccessErrorSchema.parse(json).error.code).toBe(code);
    expect(deps.authorize).not.toHaveBeenCalled();
    expect(deps.sign).not.toHaveBeenCalled();
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  }

  it.each(['GET', 'PUT', 'DELETE', 'PATCH'])('un %s es 405', async (method) => {
    await expectRejected(request({ method }), 405, 'validation');
  });

  it.each([
    ['sin cabecera', null],
    ['vacía', ''],
    ['otro esquema', 'Basic dXNlcjpwYXNz'],
    ['sin token', 'Bearer'],
    ['sin token y con espacio', 'Bearer '],
    ['con dos tokens', 'Bearer a b'],
    ['sin espacio', `Bearer${TOKEN}`],
  ])('la sesión %s es 401', async (_caso, authorization) => {
    await expectRejected(request({ authorization }), 401, 'auth');
  });

  it.each([
    ['sin id', {}],
    ['id vacío', { photoId: '' }],
    ['id que no es un UUID', { photoId: 'no-es-un-uuid' }],
    ['id con una ruta', { photoId: `${CLIENT_ID}/${PHOTO_ID}.jpg` }],
    ['id numérico', { photoId: 3 }],
    ['cuerpo que no es un objeto', 'hola'],
    ['cuerpo nulo', null],
  ])('el cuerpo %s es 400', async (_caso, body) => {
    await expectRejected(request({ body }), 400, 'validation');
  });

  it('un cuerpo que no es JSON es 400', async () => {
    await expectRejected(request({ rawBody: '{photoId:' }), 400, 'validation');
  });

  it('un cuerpo vacío es 400', async () => {
    await expectRejected(request({ rawBody: '' }), 400, 'validation');
  });
});

describe('photo-access · lo que decide la base de datos', () => {
  it.each([
    ['forbidden', 403],
    ['rate_limited', 429],
    ['auth', 401],
    ['server', 500],
  ] as const)('«%s» es %i y no firma nada', async (code, status) => {
    const deps = makeDeps({ authorize: jest.fn(async () => ({ ok: false, code }) as const) });
    const { response, json } = await run(deps, request({}));

    expect(response.status).toBe(status);
    expect(photoAccessErrorSchema.parse(json).error.code).toBe(code);
    expect(deps.sign).not.toHaveBeenCalled();
    expect(deps.log).toHaveBeenCalledWith('photo_access.denied', { code });
  });

  it('la respuesta de error no repite la sesión, el id ni la ruta', async () => {
    const deps = makeDeps({
      authorize: jest.fn(async () => ({ ok: false, code: 'forbidden' }) as const),
    });
    const { text } = await run(deps, request({}));
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain(PHOTO_ID);
    expect(text).not.toContain(CLIENT_ID);
  });

  it.each([
    ['una ruta con ..', `${CLIENT_ID}/../${CLIENT_ID}/${PHOTO_ID}.jpg`],
    ['una ruta de otro bucket', `exports/${CLIENT_ID}/${PHOTO_ID}.zip`],
    ['otra extensión', `${CLIENT_ID}/${PHOTO_ID}.png`],
    ['una subcarpeta de más', `${CLIENT_ID}/x/${PHOTO_ID}.jpg`],
    ['una ruta con barra inicial', `/${CLIENT_ID}/${PHOTO_ID}.jpg`],
    ['sin cliente', `${PHOTO_ID}.jpg`],
    ['ids que no son UUID', 'a/b.jpg'],
    ['mayúsculas', `${CLIENT_ID.toUpperCase()}/${PHOTO_ID.toUpperCase()}.jpg`],
    ['un punto que no es un punto', `${CLIENT_ID}/${PHOTO_ID}xjpg`],
    ['jpeg y no jpg', `${CLIENT_ID}/${PHOTO_ID}.jpeg`],
    [
      'mayúsculas solo en el primer grupo',
      `${CLIENT_ID}/${PHOTO_ID.replace('0193f3c6', '0193F3C6')}.jpg`,
    ],
    ['una g en el último grupo', `${CLIENT_ID.slice(0, -1)}g/${PHOTO_ID}.jpg`],
    ['un primer grupo de siete', `${CLIENT_ID.slice(1)}/${PHOTO_ID}.jpg`],
    ['letras que no son hexadecimales', `${CLIENT_ID.replace('4444', 'gggg')}/${PHOTO_ID}.jpg`],
    ['un id de menos', `${CLIENT_ID.slice(0, -1)}/${PHOTO_ID}.jpg`],
    ['un id de más', `${CLIENT_ID}0/${PHOTO_ID}.jpg`],
    ['basura detrás', `${PATH}?x=1`],
    ['salto de línea detrás', `${PATH}\n`],
    ['vacía', ''],
  ])('no firma %s aunque la devuelva la base de datos', async (_caso, path) => {
    const deps = makeDeps({ authorize: jest.fn(async () => ({ ok: true, path }) as const) });
    const { response, json } = await run(deps, request({}));

    expect(response.status).toBe(500);
    expect(photoAccessErrorSchema.parse(json).error.code).toBe('server');
    expect(deps.sign).not.toHaveBeenCalled();
    expect(deps.log).toHaveBeenCalledWith('photo_access.bad_path', { code: 'server' });
  });
});

describe('photo-access · lo que dice Storage', () => {
  it('un archivo que no está es 404', async () => {
    const deps = makeDeps({
      sign: jest.fn(async () => ({ ok: false, code: 'not_found' }) as const),
    });
    const { response, json } = await run(deps, request({}));

    expect(response.status).toBe(404);
    expect(photoAccessErrorSchema.parse(json).error.code).toBe('not_found');
    expect(deps.log).toHaveBeenCalledWith('photo_access.sign_failed', { code: 'not_found' });
  });

  it('un fallo de Storage es 500', async () => {
    const deps = makeDeps({ sign: jest.fn(async () => ({ ok: false, code: 'server' }) as const) });
    const { response } = await run(deps, request({}));
    expect(response.status).toBe(500);
    expect(deps.log).toHaveBeenCalledWith('photo_access.sign_failed', { code: 'server' });
  });

  it('una URL que no es una URL es 500: no se la pasa a nadie', async () => {
    const deps = makeDeps({
      sign: jest.fn(async () => ({ ok: true, url: 'no es una url' }) as const),
    });
    const { response, text } = await run(deps, request({}));
    expect(response.status).toBe(500);
    expect(text).not.toContain('no es una url');
    expect(deps.log).toHaveBeenCalledWith('photo_access.bad_url', { code: 'server' });
  });
});

describe('photo-access · cuando algo lanza', () => {
  it('si authorize lanza, 500 sin repetir el error y sin firmar', async () => {
    const deps = makeDeps({
      authorize: jest.fn(async () => {
        throw new Error(`fallo con ${TOKEN} y ${PATH}`);
      }),
    });
    const { response, text } = await run(deps, request({}));

    expect(response.status).toBe(500);
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain(PATH);
    expect(deps.sign).not.toHaveBeenCalled();
    expect(deps.log).toHaveBeenCalledWith('photo_access.unexpected', { code: 'server' });
  });

  it('si sign lanza, 500 sin repetir el error', async () => {
    const deps = makeDeps({
      sign: jest.fn(async () => {
        throw new Error(`fallo con ${URL_SIGNED}`);
      }),
    });
    const { response, text } = await run(deps, request({}));

    expect(response.status).toBe(500);
    expect(text).not.toContain('firmado');
    expect(deps.log).toHaveBeenCalledWith('photo_access.unexpected', { code: 'server' });
  });

  it('el registro de la función solo recibe un código, nunca la sesión, la ruta ni la URL', async () => {
    const deps = makeDeps({
      authorize: jest.fn(async () => {
        throw new Error(TOKEN);
      }),
    });
    await run(deps, request({}));
    const logged = JSON.stringify(deps.log.mock.calls);
    expect(logged).not.toContain(TOKEN);
    expect(logged).not.toContain(PATH);
    expect(logged).not.toContain(PHOTO_ID);
    for (const [, fields] of deps.log.mock.calls) {
      expect(Object.keys(fields)).toEqual(['code']);
      expect(PHOTO_ACCESS_ERROR_CODES).toContain(fields.code);
    }
  });
});

describe('bearerToken', () => {
  it.each([
    [`Bearer ${TOKEN}`, TOKEN],
    [`bearer ${TOKEN}`, TOKEN],
    [`  Bearer ${TOKEN}  `, TOKEN],
    ['Bearer a', 'a'],
  ])('«%s» → token', (header, token) => {
    expect(bearerToken(header)).toBe(token);
  });

  it.each([
    null,
    '',
    'Bearer',
    'Bearer ',
    'Basic abc',
    'Bearer a b',
    'Token abc',
    'Token Bearer abc',
    TOKEN,
  ])('«%s» → nada', (header) => {
    expect(bearerToken(header)).toBeNull();
  });
});

describe('mapAuthorizeFailure', () => {
  it.each([
    ['forbidden de la base de datos', { code: '42501', message: 'forbidden' }, 403, 'forbidden'],
    ['forbidden sin el HTTP', { code: '42501', message: 'forbidden' }, null, 'forbidden'],
    ['límite', { code: 'P0001', message: 'rate_limited' }, 400, 'rate_limited'],
    [
      'sin permiso de ejecución (clave anónima como sesión)',
      { code: '42501', message: 'permission denied for function request_photo_access' },
      403,
      'auth',
    ],
    ['sesión mal firmada', { code: 'PGRST301', message: 'JWSError' }, 401, 'auth'],
    ['sesión caducada', { code: 'PGRST303', message: 'JWT expired' }, 401, 'auth'],
    ['sesión mal firmada sin el HTTP', { code: 'PGRST301', message: 'JWSError' }, null, 'auth'],
    ['sesión caducada sin el HTTP', { code: 'PGRST303', message: 'JWT expired' }, 400, 'auth'],
    ['un 401 sin código', { message: 'Unauthorized' }, 401, 'auth'],
    ['un fallo interno', { code: 'XX000', message: 'internal error' }, 500, 'server'],
    ['otra excepción de la RPC', { code: 'P0001', message: 'conflict' }, 400, 'server'],
    ['un forbidden con otro código', { code: '23505', message: 'forbidden' }, 409, 'server'],
    ['un rate_limited con otro código', { code: '42501', message: 'rate_limited' }, 403, 'auth'],
    ['un error sin forma', 'boom', null, 'server'],
    ['nada', undefined, null, 'server'],
    ['nulo', null, null, 'server'],
  ])('%s', (_caso, failure, status, expected) => {
    expect(mapAuthorizeFailure(failure, status)).toBe(expected);
  });
});

describe('mapSignFailure', () => {
  it.each([
    [
      '404 en el cuerpo (dentro de un HTTP 400)',
      { statusCode: '404', status: 400, message: 'Object not found' },
      'not_found',
    ],
    ['404 numérico', { statusCode: 404, message: 'x' }, 'not_found'],
    [
      '404 en el cuerpo manda sobre el HTTP',
      { statusCode: '404', status: 400, message: 'x' },
      'not_found',
    ],
    [
      '500 en el cuerpo manda sobre el HTTP',
      { statusCode: '500', status: 404, message: 'x' },
      'server',
    ],
    ['404 solo en status', { status: 404, message: 'x' }, 'not_found'],
    ['solo el texto', { message: 'Object not found' }, 'not_found'],
    ['el texto en otro tamaño de letra', { message: 'OBJECT NOT FOUND' }, 'not_found'],
    [
      'sin permiso de Storage',
      { statusCode: '403', status: 403, message: 'new row violates row-level security policy' },
      'server',
    ],
    ['fallo del servicio', { statusCode: '500', status: 500, message: 'internal' }, 'server'],
    ['un error sin forma', 'boom', 'server'],
    ['nada', undefined, 'server'],
    ['sin estado', {}, 'server'],
  ])('%s', (_caso, failure, expected) => {
    expect(mapSignFailure(failure)).toBe(expected);
  });
});
