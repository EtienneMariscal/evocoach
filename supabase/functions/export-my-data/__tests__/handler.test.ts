import { EXPORT_MY_DATA_ERROR_CODES } from '@contracts/export-my-data';

import type { AccountData, ExportedPhoto } from '../files';
import { ExportFailure, createExportMyDataHandler, type ExportMyDataDeps } from '../handler';

// Una sesión inventada, sin forma de JWT y de poca entropía a propósito: el escáner de secretos del CI marca las dos cosas.
const TOKEN = 'prueba-prueba-prueba';
const EXPORT = { id: 'copia', userId: 'persona' };
const EXPIRES = '2026-12-28T10:00:00.123456+00:00';
const DATA: AccountData = {
  version: 1,
  generated_at: '2026-12-27T10:00:00+00:00',
  account: {},
  tables: { profiles: [{ full_name: 'Persona' }] },
};
const photo = (n: number, stored = true): ExportedPhoto => ({
  id: `f${n}`,
  path: `persona/f${n}.jpg`,
  localDate: '2026-12-01',
  pose: 'front',
  stored,
});

function makeDeps(
  state: { files: number; expiresAt: string | null },
  photos: ExportedPhoto[] = [],
) {
  return {
    requestExport: jest.fn<ReturnType<ExportMyDataDeps['requestExport']>, [string]>(async () => ({
      ...EXPORT,
      ...state,
    })),
    readyExport: jest.fn<ReturnType<ExportMyDataDeps['readyExport']>, [string]>(async () => ({
      ...EXPORT,
      files: 3,
      readyAt: '2026-12-27T10:00:00+00:00',
    })),
    readData: jest.fn(async (_token: string) => DATA),
    listPhotos: jest.fn(async (_token: string, _id: string) => photos),
    downloadPhoto: jest.fn(async (path: string) => new TextEncoder().encode(`JPEG de ${path}`)),
    upload: jest.fn(async (_path: string, _data: Uint8Array) => {}),
    advance: jest.fn(async (_id: string, step: { files: number; uploaded: boolean }) => ({
      files: step.files + Number(step.uploaded),
      expiresAt: null as string | null,
    })),
    sign: jest.fn(async (path: string, _ttl: number, _name: string) => `https://abc.test/${path}`),
    now: () => new Date('2026-12-27T10:00:00Z'),
    log: jest.fn(),
  } satisfies ExportMyDataDeps;
}

async function call(deps: ExportMyDataDeps, body: unknown, init: RequestInit = {}) {
  const response = await createExportMyDataHandler(deps)(
    new Request('http://localhost/functions/v1/export-my-data', {
      method: 'POST',
      headers: { Authorization: `Bearer ${TOKEN}` },
      body: typeof body === 'string' ? body : JSON.stringify(body),
      ...init,
    }),
  );
  return { status: response.status, headers: response.headers, json: await response.json() };
}
const prepare = (deps: ExportMyDataDeps) => call(deps, { action: 'prepare' });
const names = (bytes: Uint8Array | undefined) =>
  [
    ...new TextDecoder('latin1')
      .decode(bytes)
      .matchAll(/PK\x03\x04.{26}([\w./-]+?\.(?:jpg|txt|json|csv))/gs),
  ].map((match) => match[1]);

describe('export-my-data · preparar', () => {
  it('lo primero son los datos', async () => {
    const deps = makeDeps({ files: 0, expiresAt: null });
    expect(await prepare(deps)).toMatchObject({ status: 200, json: { files: 1, expiresAt: null } });

    expect(deps.requestExport).toHaveBeenCalledWith(TOKEN);
    expect(deps.readData).toHaveBeenCalledWith(TOKEN);
    expect(deps.upload).toHaveBeenCalledTimes(1);
    expect(deps.upload.mock.calls[0]?.[0]).toBe('persona/copia.zip');
    expect(names(deps.upload.mock.calls[0]?.[1])).toEqual([
      'LEEME.txt',
      'datos.json',
      'csv/perfil.csv',
    ]);
    expect(deps.advance).toHaveBeenCalledWith('copia', {
      files: 0,
      lastPhotoId: null,
      uploaded: true,
    });
    expect(deps.listPhotos).not.toHaveBeenCalled();
  });

  it('después, las fotos que tocan, en un archivo con su número', async () => {
    const deps = makeDeps(
      { files: 1, expiresAt: null },
      [1, 2, 3, 4, 5].map((n) => photo(n)),
    );
    deps.advance.mockResolvedValueOnce({ files: 2, expiresAt: EXPIRES });
    expect((await prepare(deps)).json).toEqual({ files: 2, expiresAt: EXPIRES });

    expect(deps.listPhotos).toHaveBeenCalledWith(TOKEN, 'copia');
    expect(deps.upload.mock.calls.map(([path]) => path)).toEqual(['persona/copia-2.zip']);
    expect(names(deps.upload.mock.calls[0]?.[1])).toEqual(
      [1, 2, 3, 4, 5].map((n) => `fotos/2026-12-01-frente-f${n}.jpg`),
    );
    expect(deps.advance).toHaveBeenCalledWith('copia', {
      files: 1,
      lastPhotoId: 'f5',
      uploaded: true,
    });
    expect(deps.readData).not.toHaveBeenCalled();
  });

  it('no pide a Storage más de cuatro a la vez', async () => {
    const deps = makeDeps(
      { files: 1, expiresAt: null },
      [1, 2, 3, 4, 5, 6].map((n) => photo(n)),
    );
    let open = 0;
    let most = 0;
    deps.downloadPhoto.mockImplementation(async () => {
      open += 1;
      most = Math.max(most, open);
      await new Promise((resolve) => setTimeout(resolve, 1));
      open -= 1;
      return new Uint8Array(1);
    });
    await prepare(deps);
    expect(deps.downloadPhoto).toHaveBeenCalledTimes(6);
    expect(most).toBe(4);
  });

  it('se salta la foto que ya no tiene archivo, y el cursor pasa de ella', async () => {
    const deps = makeDeps({ files: 4, expiresAt: null }, [photo(1), photo(2, false)]);
    await prepare(deps);
    expect(deps.downloadPhoto.mock.calls).toEqual([['persona/f1.jpg']]);
    expect(deps.upload.mock.calls[0]?.[0]).toBe('persona/copia-5.zip');
    expect(deps.advance).toHaveBeenCalledWith('copia', {
      files: 4,
      lastPhotoId: 'f2',
      uploaded: true,
    });
  });

  it.each([
    ['ninguna tiene archivo', [photo(1, false)], 'f1'],
    ['las ha borrado mientras tanto', [], null],
  ])('si %s no sube un .zip vacío', async (_case, photos, lastPhotoId) => {
    const deps = makeDeps({ files: 2, expiresAt: null }, photos);
    expect((await prepare(deps)).json).toEqual({ files: 2, expiresAt: null });
    expect(deps.upload).not.toHaveBeenCalled();
    expect(deps.advance).toHaveBeenCalledWith('copia', { files: 2, lastPhotoId, uploaded: false });
  });

  it('si ya está lista lo dice y no hace nada, ni enseña de quién es', async () => {
    const deps = makeDeps({ files: 3, expiresAt: EXPIRES });
    expect((await prepare(deps)).json).toEqual({ files: 3, expiresAt: EXPIRES });
    expect(deps.readData).not.toHaveBeenCalled();
    expect(deps.listPhotos).not.toHaveBeenCalled();
    expect(deps.advance).not.toHaveBeenCalled();
  });

  it.each([
    ['downloadPhoto', { files: 1, expiresAt: null }],
    ['upload', { files: 1, expiresAt: null }],
    ['upload', { files: 0, expiresAt: null }],
    ['readData', { files: 0, expiresAt: null }],
  ] as const)(
    'si falla %s no anota el archivo: la siguiente llamada lo repite',
    async (dep, state) => {
      const deps = makeDeps(state, [photo(1)]);
      deps[dep].mockRejectedValueOnce(new Error('persona/f1.jpg'));
      const { status, json } = await prepare(deps);
      expect(status).toBe(500);
      expect(json).toEqual({ error: { code: 'server', message: 'Error interno' } });
      expect(deps.advance).not.toHaveBeenCalled();
      expect(deps.log.mock.calls).toEqual([['export_my_data.prepare_failed', { code: 'server' }]]);
    },
  );
});

describe('export-my-data · descargar', () => {
  it.each([
    [1, 'persona/copia.zip', 'evocoach-datos-2026-12-27.zip'],
    [2, 'persona/copia-2.zip', 'evocoach-fotos-1-2026-12-27.zip'],
    [3, 'persona/copia-3.zip', 'evocoach-fotos-2-2026-12-27.zip'],
  ])(
    'el archivo %i se firma cinco minutos, con un nombre que se entiende',
    async (file, path, name) => {
      const deps = makeDeps({ files: 0, expiresAt: null });
      const { status, headers, json } = await call(deps, { action: 'download', file });
      expect(status).toBe(200);
      expect(json).toEqual({ url: `https://abc.test/${path}`, expiresInSeconds: 300 });
      expect(headers.get('Cache-Control')).toBe('no-store');
      expect(headers.get('Content-Type')).toBe('application/json');
      expect(deps.readyExport).toHaveBeenCalledWith(TOKEN);
      expect(deps.sign).toHaveBeenCalledWith(path, 300, name);
      expect(deps.requestExport).not.toHaveBeenCalled();
    },
  );

  it('un archivo que no hay, o una copia que no está lista, no se firman', async () => {
    const deps = makeDeps({ files: 0, expiresAt: null });
    expect(await call(deps, { action: 'download', file: 4 })).toMatchObject({
      status: 404,
      json: { error: { code: 'not_found' } },
    });
    deps.readyExport.mockResolvedValueOnce(null);
    expect((await call(deps, { action: 'download', file: 1 })).status).toBe(404);
    expect(deps.sign).not.toHaveBeenCalled();
    expect(deps.log).toHaveBeenLastCalledWith('export_my_data.download_failed', {
      code: 'not_found',
    });
  });
});

describe('export-my-data · peticiones que no valen', () => {
  it.each([
    'esto no es JSON',
    'null',
    {},
    { action: 'borrar' },
    { action: 'download' },
    { action: 'download', file: 0 },
    { action: 'download', file: 1.5 },
    { action: 'download', file: '1' },
    { action: 'download', file: 32768 },
  ])('%j', async (body) => {
    const deps = makeDeps({ files: 0, expiresAt: null });
    expect(await call(deps, body)).toMatchObject({
      status: 400,
      json: { error: { code: 'validation' } },
    });
    expect(deps.requestExport).not.toHaveBeenCalled();
    expect(deps.readyExport).not.toHaveBeenCalled();
  });

  it('sin sesión, o sin ser una POST', async () => {
    const deps = makeDeps({ files: 0, expiresAt: null });
    expect((await call(deps, { action: 'prepare' }, { headers: {} })).status).toBe(401);
    expect((await call(deps, '', { method: 'GET', body: undefined })).status).toBe(405);
    expect(deps.requestExport).not.toHaveBeenCalled();
  });

  it.each([
    ['auth', 401],
    ['forbidden', 403],
    ['rate_limited', 429],
    ['server', 500],
  ] as const)('un fallo %s de la base sale con su código', async (code, status) => {
    const deps = makeDeps({ files: 0, expiresAt: null });
    deps.requestExport.mockRejectedValueOnce(new ExportFailure(code));
    const reply = await prepare(deps);
    expect(reply).toMatchObject({ status, json: { error: { code } } });
    expect(EXPORT_MY_DATA_ERROR_CODES).toContain(code);
    expect(deps.log.mock.calls).toEqual([['export_my_data.prepare_failed', { code }]]);
  });

  it('una respuesta que no es la del contrato es un fallo, no se manda', async () => {
    const deps = makeDeps({ files: 3, expiresAt: 'mañana' });
    expect((await prepare(deps)).status).toBe(500);
    deps.sign.mockResolvedValueOnce('persona/copia.zip');
    expect((await call(deps, { action: 'download', file: 1 })).status).toBe(500);
  });
});
