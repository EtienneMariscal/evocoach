import { AppError } from '@/core/errors';
import {
  deletePhotoFile,
  ensureCameraAccess,
  openAppSettings,
  openPhotoEncoder,
  pickPhoto,
  type EncodedPhoto,
  type PhotoEncoder,
} from '@/core/media';

import { PHOTO_JPEG_QUALITIES, PHOTO_MAX_BYTES, PHOTO_MAX_EDGE_PX } from '../../domain/photo-rules';
import { photoCapture } from '../photo-capture';

jest.mock('@/core/media', () => ({
  deletePhotoFile: jest.fn(),
  ensureCameraAccess: jest.fn(),
  openAppSettings: jest.fn(),
  openPhotoEncoder: jest.fn(),
  pickPhoto: jest.fn(),
}));

const access = jest.mocked(ensureCameraAccess);
const pick = jest.mocked(pickPhoto);
const openEncoder = jest.mocked(openPhotoEncoder);
const remove = jest.mocked(deletePhotoFile);

const PICKED = { uri: 'file:///cache/ImagePicker/original.jpg', width: 4000, height: 3000 };

/** El JPEG de un intento: su nombre dice con qué calidad se hizo, y pesa lo que diga `weights` para esa calidad. */
const encoded = (quality: number, bytes: number): EncodedPhoto => ({
  uri: `file:///cache/ImageManipulator/q${String(quality)}.jpg`,
  width: 1600,
  height: 1200,
  bytes,
});

/** Un codificador que pesa lo que diga cada calidad (lo que no se nombre, 1 byte: cabe). */
function useEncoder(weights: Record<number, number>) {
  const save = jest.fn((quality: number) =>
    Promise.resolve(encoded(quality, weights[quality] ?? 1)),
  );
  const close = jest.fn();
  const encoder: PhotoEncoder = { save, close };
  openEncoder.mockResolvedValue(encoder);
  return { save, close };
}

beforeEach(() => {
  jest.clearAllMocks();
  access.mockResolvedValue('granted');
  pick.mockResolvedValue(PICKED);
});

describe('photoCapture.prepare', () => {
  it('con la cámara pide el permiso, hace la foto y la deja lista con la mejor calidad que cabe', async () => {
    const { save, close } = useEncoder({ 0.8: 412_000 });

    const outcome = await photoCapture.prepare('camera');

    expect(outcome).toEqual({ kind: 'ready', photo: encoded(0.8, 412_000) });
    expect(access).toHaveBeenCalledTimes(1);
    expect(pick).toHaveBeenCalledWith('camera');
    expect(openEncoder).toHaveBeenCalledWith(PICKED, PHOTO_MAX_EDGE_PX);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(0.8);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('con la galería no pide el permiso de la cámara', async () => {
    useEncoder({});

    const outcome = await photoCapture.prepare('library');

    expect(outcome.kind).toBe('ready');
    expect(access).not.toHaveBeenCalled();
    expect(pick).toHaveBeenCalledWith('library');
  });

  it('baja la calidad hasta que cabe y borra los intentos que no caben', async () => {
    const { save } = useEncoder({ 0.8: 900_000, 0.7: PHOTO_MAX_BYTES + 1, 0.6: PHOTO_MAX_BYTES });

    const outcome = await photoCapture.prepare('library');

    expect(save.mock.calls.map(([quality]) => quality)).toEqual([0.8, 0.7, 0.6]);
    expect(outcome).toEqual({ kind: 'ready', photo: encoded(0.6, PHOTO_MAX_BYTES) });
    expect(remove).toHaveBeenCalledWith(encoded(0.8, 0).uri);
    expect(remove).toHaveBeenCalledWith(encoded(0.7, 0).uri);
    expect(remove).not.toHaveBeenCalledWith(encoded(0.6, 0).uri);
  });

  it('borra siempre la original del selector (lleva ubicación y datos de la cámara)', async () => {
    useEncoder({});

    await photoCapture.prepare('library');

    expect(remove).toHaveBeenCalledWith(PICKED.uri);
  });

  it('si ni a la peor calidad cabe, falla con `photo_too_large` sin dejar ningún fichero y libera el codificador', async () => {
    const huge = Object.fromEntries(PHOTO_JPEG_QUALITIES.map((quality) => [quality, 5_000_000]));
    const { save, close } = useEncoder(huge);

    const error = await photoCapture.prepare('library').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('photo_too_large');
    expect(save).toHaveBeenCalledTimes(PHOTO_JPEG_QUALITIES.length);
    for (const quality of PHOTO_JPEG_QUALITIES) {
      expect(remove).toHaveBeenCalledWith(encoded(quality, 0).uri);
    }
    expect(remove).toHaveBeenCalledWith(PICKED.uri);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('si no se puede cargar la foto, la propaga y también borra la original', async () => {
    openEncoder.mockRejectedValue(new AppError('photo_processing_failed'));

    await expect(photoCapture.prepare('library')).rejects.toMatchObject({
      code: 'photo_processing_failed',
    });
    expect(remove).toHaveBeenCalledWith(PICKED.uri);
  });

  it('si falla al guardar, libera el codificador y borra la original', async () => {
    const close = jest.fn();
    openEncoder.mockResolvedValue({
      save: jest.fn(() => Promise.reject(new AppError('photo_processing_failed'))),
      close,
    });

    await expect(photoCapture.prepare('camera')).rejects.toMatchObject({
      code: 'photo_processing_failed',
    });
    expect(close).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith(PICKED.uri);
  });

  it('con la cámara denegada no abre la cámara y avisa de que se puede volver a preguntar', async () => {
    access.mockResolvedValue('denied');

    await expect(photoCapture.prepare('camera')).resolves.toEqual({ kind: 'camera_denied' });
    expect(pick).not.toHaveBeenCalled();
  });

  it('con la cámara bloqueada no abre la cámara y avisa de que solo se arregla en los ajustes', async () => {
    access.mockResolvedValue('blocked');

    await expect(photoCapture.prepare('camera')).resolves.toEqual({ kind: 'camera_blocked' });
    expect(pick).not.toHaveBeenCalled();
  });

  it('volverse atrás sin elegir no es un fallo ni toca ningún fichero', async () => {
    pick.mockResolvedValue(null);

    await expect(photoCapture.prepare('library')).resolves.toEqual({ kind: 'canceled' });
    expect(openEncoder).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it('un fallo al abrir la cámara o la galería se propaga tal cual', async () => {
    pick.mockRejectedValue(new AppError('photo_unavailable'));

    await expect(photoCapture.prepare('library')).rejects.toMatchObject({
      code: 'photo_unavailable',
    });
  });
});

describe('photoCapture.discard y openSettings', () => {
  it('discard borra el fichero de la foto', () => {
    photoCapture.discard(encoded(0.8, 1));

    expect(remove).toHaveBeenCalledWith(encoded(0.8, 1).uri);
  });

  it('openSettings abre los ajustes de la app', async () => {
    jest.mocked(openAppSettings).mockResolvedValue(undefined);

    await photoCapture.openSettings();

    expect(openAppSettings).toHaveBeenCalledTimes(1);
  });
});
