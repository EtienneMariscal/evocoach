import { AppError } from '@/core/errors';
import { logger } from '@/core/logging';
import { getSupabase } from '@/core/supabase';
import { uploadToStorage } from '@/core/supabase/storage-upload';
import { UploadCancelledError } from '@/core/supabase/upload-cancelled-error';

import { photosRepository, type SavePhotoInput } from '../photos-repository';

jest.mock('@/core/supabase', () => ({ getSupabase: jest.fn() }));
jest.mock('@/core/supabase/storage-upload', () => ({ uploadToStorage: jest.fn() }));

const upload = jest.mocked(uploadToStorage);
const supabase = jest.mocked(getSupabase);

const CLIENT = '01990000-0000-7000-8000-00000000000a';
const PHOTO_ID = '01990000-0000-7000-8000-00000000000b';
const PATH = `${CLIENT}/${PHOTO_ID}.jpg`;
const SIGNED_URL = `https://project.supabase.co/storage/v1/object/sign/progress-photos/${PATH}?token=firma-de-prueba`;

const INPUT: SavePhotoInput = {
  clientId: CLIENT,
  photoId: PHOTO_ID,
  photo: {
    uri: 'file:///cache/ImageManipulator/ready.jpg',
    width: 1600,
    height: 1200,
    bytes: 412_000,
  },
  details: { pose: 'front', localDate: '2026-12-09' },
};

const insert = jest.fn();
// La lectura de la lista: `select(...).eq(...).order(...).order(...).limit(...)`.
const limit = jest.fn();
const orderById = jest.fn(() => ({ limit }));
const orderByDate = jest.fn(() => ({ order: orderById }));
const eqClient = jest.fn(() => ({ order: orderByDate }));
const select = jest.fn(() => ({ eq: eqClient }));
// El borrado de la fila: `delete().eq('id', ...).eq('client_id', ...)`.
const eqOwner = jest.fn();
const eqId = jest.fn(() => ({ eq: eqOwner }));
const deleteRows = jest.fn(() => ({ eq: eqId }));
const from = jest.fn(() => ({ insert, select, delete: deleteRows }));
const removeObjects = jest.fn();
const createSignedUrl = jest.fn();
const storageFrom = jest.fn(() => ({ remove: removeObjects, createSignedUrl }));
const order: string[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  order.length = 0;
  supabase.mockReturnValue({ from, storage: { from: storageFrom } } as never);
  upload.mockImplementation(() => {
    order.push('upload');
    return Promise.resolve('uploaded');
  });
  insert.mockImplementation(() => {
    order.push('insert');
    return Promise.resolve({ data: null, error: null });
  });
  removeObjects.mockResolvedValue({ data: [], error: null });
  limit.mockResolvedValue({ data: [], error: null });
  eqOwner.mockResolvedValue({ data: null, error: null });
  createSignedUrl.mockResolvedValue({ data: { signedUrl: SIGNED_URL }, error: null });
});

describe('photosRepository.save · lo que se manda', () => {
  it('sube el archivo al bucket privado en la carpeta del cliente y después escribe la fila', async () => {
    await photosRepository.save(INPUT);

    expect(order).toEqual(['upload', 'insert']);
    expect(upload).toHaveBeenCalledWith({
      bucket: 'progress-photos',
      path: PATH,
      fileUri: INPUT.photo.uri,
      contentType: 'image/jpeg',
    });
    expect(from).toHaveBeenCalledWith('progress_photos');
    expect(insert).toHaveBeenCalledWith({
      id: PHOTO_ID,
      client_id: CLIENT,
      local_date: '2026-12-09',
      pose: 'front',
      storage_path: PATH,
      width: 1600,
      height: 1200,
      size_bytes: 412_000,
    });
  });

  it('pasa el progreso y la señal de cancelación solo si los hay', async () => {
    const onProgress = jest.fn();
    const controller = new AbortController();

    await photosRepository.save({ ...INPUT, onProgress, signal: controller.signal });

    expect(upload).toHaveBeenCalledWith(
      expect.objectContaining({ onProgress, signal: controller.signal }),
    );
    upload.mockClear();
    await photosRepository.save(INPUT);
    expect(upload.mock.calls[0]?.[0]).not.toHaveProperty('onProgress');
    expect(upload.mock.calls[0]?.[0]).not.toHaveProperty('signal');
  });
});

describe('photosRepository.save · reintentos', () => {
  it('un archivo que ya estaba (un intento anterior sí llegó) no es un fallo: sigue con la fila', async () => {
    upload.mockResolvedValue('already_exists');

    await expect(photosRepository.save(INPUT)).resolves.toBeUndefined();

    expect(insert).toHaveBeenCalledTimes(1);
  });

  it('una fila que ya estaba (clave repetida) cuenta como guardada y no retira nada', async () => {
    insert.mockResolvedValue({
      data: null,
      error: { code: '23505', message: 'duplicate key value violates unique constraint' },
    });

    await expect(photosRepository.save(INPUT)).resolves.toBeUndefined();

    expect(removeObjects).not.toHaveBeenCalled();
  });

  it('otra violación de una restricción NO es «ya estaba»', async () => {
    insert.mockResolvedValue({ data: null, error: { code: '23514', message: 'check' } });

    await expect(photosRepository.save(INPUT)).rejects.toMatchObject({ code: 'validation' });
  });
});

describe('photosRepository.save · fallos', () => {
  it('si falla la subida no escribe la fila', async () => {
    upload.mockRejectedValue(new AppError('network'));

    await expect(photosRepository.save(INPUT)).rejects.toMatchObject({ code: 'network' });

    expect(insert).not.toHaveBeenCalled();
    expect(removeObjects).not.toHaveBeenCalled();
  });

  it('una subida cancelada llega tal cual y no escribe la fila', async () => {
    upload.mockRejectedValue(new UploadCancelledError());

    await expect(photosRepository.save(INPUT)).rejects.toBeInstanceOf(UploadCancelledError);

    expect(insert).not.toHaveBeenCalled();
  });

  it('si la fila falla por algo que repetir no arregla, retira el archivo y lanza el error', async () => {
    insert.mockResolvedValue({
      data: null,
      error: { code: '42501', message: 'row-level security' },
    });

    await expect(photosRepository.save(INPUT)).rejects.toMatchObject({ code: 'forbidden' });

    expect(storageFrom).toHaveBeenCalledWith('progress-photos');
    expect(removeObjects).toHaveBeenCalledWith([PATH]);
  });

  it('si la fila falla por algo que repetir sí arregla (red), deja el archivo para el reintento', async () => {
    insert.mockRejectedValue(new TypeError('Network request failed'));

    await expect(photosRepository.save(INPUT)).rejects.toMatchObject({
      code: 'network',
      retryable: true,
    });

    expect(removeObjects).not.toHaveBeenCalled();
  });

  it('si no puede retirar el archivo solo lo anota y lanza el error de la fila', async () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    insert.mockResolvedValue({
      data: null,
      error: { code: '42501', message: 'row-level security' },
    });
    removeObjects.mockResolvedValue({ data: null, error: { message: 'gone' } });

    await expect(photosRepository.save(INPUT)).rejects.toMatchObject({ code: 'forbidden' });

    expect(warn).toHaveBeenCalledWith('photos.orphan_cleanup_failed', expect.anything());
  });

  it('si retirar el archivo lanza, tampoco tapa el error de la fila', async () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    insert.mockResolvedValue({
      data: null,
      error: { code: '42501', message: 'row-level security' },
    });
    removeObjects.mockRejectedValue(new Error('offline'));

    await expect(photosRepository.save(INPUT)).rejects.toMatchObject({ code: 'forbidden' });

    expect(warn).toHaveBeenCalledWith('photos.orphan_cleanup_failed', expect.anything());
  });
});

const ROW = {
  id: PHOTO_ID,
  local_date: '2026-12-09',
  pose: 'front',
  storage_path: PATH,
  width: 1200,
  height: 1600,
  size_bytes: 412_000,
};

describe('photosRepository.list', () => {
  it('lee las fotos del cliente, la más reciente primero y con tope, y las devuelve en camelCase', async () => {
    limit.mockResolvedValue({ data: [ROW], error: null });

    const photos = await photosRepository.list(CLIENT);

    expect(from).toHaveBeenCalledWith('progress_photos');
    expect(select).toHaveBeenCalledWith(
      'id, local_date, pose, storage_path, width, height, size_bytes',
    );
    // El cliente se pide de forma explícita: la RLS también deja leer al profesional vinculado.
    expect(eqClient).toHaveBeenCalledWith('client_id', CLIENT);
    expect(orderByDate).toHaveBeenCalledWith('local_date', { ascending: false });
    expect(orderById).toHaveBeenCalledWith('id', { ascending: false });
    expect(limit).toHaveBeenCalledWith(200);
    expect(photos).toEqual([
      {
        id: PHOTO_ID,
        localDate: '2026-12-09',
        pose: 'front',
        storagePath: PATH,
        width: 1200,
        height: 1600,
        sizeBytes: 412_000,
      },
    ]);
  });

  it.each(['front', 'side', 'back'] as const)(
    'conserva la postura «%s» de cada foto',
    async (pose) => {
      limit.mockResolvedValue({ data: [{ ...ROW, pose }], error: null });

      const photos = await photosRepository.list(CLIENT);

      expect(photos.map((photo) => photo.pose)).toEqual([pose]);
    },
  );

  it('sin fotos devuelve una lista vacía', async () => {
    await expect(photosRepository.list(CLIENT)).resolves.toEqual([]);
  });

  it.each([
    ['una postura que no existe', { ...ROW, pose: 'top' }],
    ['un día que no es un día', { ...ROW, local_date: '09/12/2026' }],
    ['una ruta que no es texto', { ...ROW, storage_path: 7 }],
    ['una medida que no es un número', { ...ROW, width: '1200' }],
    ['una fila sin id', { ...ROW, id: undefined }],
  ])(
    '%s: lanza un error desconocido en vez de enseñar una galería a medias',
    async (_caso, row) => {
      limit.mockResolvedValue({ data: [ROW, row], error: null });
      await expect(photosRepository.list(CLIENT)).rejects.toMatchObject({ code: 'unknown' });
    },
  );

  it('un fallo del servidor lanza un AppError sin el mensaje del servidor', async () => {
    limit.mockResolvedValue({
      data: null,
      error: { code: '42501', message: 'permission denied for table progress_photos' },
    });

    const failure: unknown = await photosRepository.list(CLIENT).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'auth' });
    expect(JSON.stringify(failure)).not.toContain('permission denied');
  });
});

describe('photosRepository.signedUrl', () => {
  it('firma la ruta del archivo en el bucket privado, con la vigencia de 10 minutos', async () => {
    await expect(photosRepository.signedUrl(PATH)).resolves.toBe(SIGNED_URL);

    expect(storageFrom).toHaveBeenCalledWith('progress-photos');
    expect(createSignedUrl).toHaveBeenCalledWith(PATH, 600);
  });

  it('un fallo de Storage lanza un AppError sin su mensaje ni la ruta', async () => {
    createSignedUrl.mockResolvedValue({
      data: null,
      error: { message: `Object not found: ${PATH}`, status: 404, statusCode: '404' },
    });

    const failure: unknown = await photosRepository
      .signedUrl(PATH)
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AppError);
    expect(failure).toMatchObject({ code: 'not_found' });
    expect(JSON.stringify(failure)).not.toContain(CLIENT);
  });

  it('una respuesta sin URL, o con una que no es una URL, es un error desconocido', async () => {
    createSignedUrl.mockResolvedValue({ data: {}, error: null });
    await expect(photosRepository.signedUrl(PATH)).rejects.toMatchObject({ code: 'unknown' });
    createSignedUrl.mockResolvedValue({ data: { signedUrl: 'no-es-una-url' }, error: null });
    await expect(photosRepository.signedUrl(PATH)).rejects.toMatchObject({ code: 'unknown' });
    createSignedUrl.mockResolvedValue({ data: null, error: null });
    await expect(photosRepository.signedUrl(PATH)).rejects.toMatchObject({ code: 'unknown' });
  });

  it('si la petición se cae (sin red), lanza el AppError de red', async () => {
    createSignedUrl.mockRejectedValue(new TypeError('Network request failed'));
    await expect(photosRepository.signedUrl(PATH)).rejects.toMatchObject({ code: 'network' });
  });
});

describe('photosRepository.remove', () => {
  beforeEach(() => {
    removeObjects.mockImplementation(() => {
      order.push('object');
      return Promise.resolve({ data: [{ name: PATH }], error: null });
    });
    eqOwner.mockImplementation(() => {
      order.push('row');
      return Promise.resolve({ data: null, error: null });
    });
  });

  it('quita primero el archivo del bucket y después la fila, las dos con las claves de esa foto', async () => {
    await photosRepository.remove({ clientId: CLIENT, photoId: PHOTO_ID });

    expect(order).toEqual(['object', 'row']);
    expect(storageFrom).toHaveBeenCalledWith('progress-photos');
    // La ruta se construye con los ids, no se toma de nada que llegara de fuera.
    expect(removeObjects).toHaveBeenCalledWith([PATH]);
    expect(from).toHaveBeenCalledWith('progress_photos');
    expect(eqId).toHaveBeenCalledWith('id', PHOTO_ID);
    expect(eqOwner).toHaveBeenCalledWith('client_id', CLIENT);
  });

  it('un archivo que ya no estaba no es un fallo: se quita la fila (repetir tras un fallo a medias)', async () => {
    removeObjects.mockImplementation(() => {
      order.push('object');
      return Promise.resolve({ data: [], error: null });
    });

    await expect(
      photosRepository.remove({ clientId: CLIENT, photoId: PHOTO_ID }),
    ).resolves.toBeUndefined();
    expect(order).toEqual(['object', 'row']);
  });

  it('si no se pudo quitar el archivo, la fila se queda (la foto sigue en la galería para reintentar)', async () => {
    removeObjects.mockResolvedValue({ data: null, error: { message: 'x', status: 500 } });

    await expect(
      photosRepository.remove({ clientId: CLIENT, photoId: PHOTO_ID }),
    ).rejects.toMatchObject({ code: 'server' });
    expect(deleteRows).not.toHaveBeenCalled();
  });

  it('si el archivo se quitó y la fila no, lanza el error: al repetir, quitar el archivo ausente no estorba', async () => {
    eqOwner.mockResolvedValue({ data: null, error: { code: '57014', message: 'timeout' } });

    await expect(
      photosRepository.remove({ clientId: CLIENT, photoId: PHOTO_ID }),
    ).rejects.toBeInstanceOf(AppError);
    expect(removeObjects).toHaveBeenCalledTimes(1);
  });

  it('una fila que ya no estaba (otro dispositivo la borró) tampoco es un fallo', async () => {
    eqOwner.mockResolvedValue({ data: [], error: null });
    await expect(
      photosRepository.remove({ clientId: CLIENT, photoId: PHOTO_ID }),
    ).resolves.toBeUndefined();
  });
});
