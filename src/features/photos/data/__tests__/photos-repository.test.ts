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
const from = jest.fn(() => ({ insert }));
const removeObjects = jest.fn();
const storageFrom = jest.fn(() => ({ remove: removeObjects }));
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
