import { File, Paths } from 'expo-file-system';
import { ImageManipulator } from 'expo-image-manipulator';
import {
  getCameraPermissionsAsync,
  launchCameraAsync,
  launchImageLibraryAsync,
  requestCameraPermissionsAsync,
} from 'expo-image-picker';
import { Linking } from 'react-native';

import { AppError } from '@/core/errors';
import { logger } from '@/core/logging';

import {
  deletePhotoFile,
  ensureCameraAccess,
  openAppSettings,
  openPhotoEncoder,
  pickPhoto,
} from '../photo-device';

const CACHE = 'file:///data/user/0/app.evocoach.dev/cache/';

jest.mock('expo-file-system', () => ({
  File: jest.fn(),
  Paths: { cache: { uri: 'file:///data/user/0/app.evocoach.dev/cache/' } },
}));
jest.mock('expo-image-manipulator', () => ({
  ImageManipulator: { manipulate: jest.fn() },
  SaveFormat: { JPEG: 'jpeg' },
}));
jest.mock('expo-image-picker', () => ({
  getCameraPermissionsAsync: jest.fn(),
  requestCameraPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));
jest.mock('@/core/logging', () => ({ logger: { warn: jest.fn() } }));

const getPermission = jest.mocked(getCameraPermissionsAsync);
const requestPermission = jest.mocked(requestCameraPermissionsAsync);
const launchCamera = jest.mocked(launchCameraAsync);
const launchLibrary = jest.mocked(launchImageLibraryAsync);
const manipulate = jest.mocked(ImageManipulator.manipulate);
const FileMock = jest.mocked(File);

const permission = (granted: boolean, canAskAgain: boolean) =>
  ({ granted, canAskAgain, status: granted ? 'granted' : 'denied', expires: 'never' }) as never;

beforeEach(() => {
  jest.clearAllMocks();
});

describe('ensureCameraAccess', () => {
  it('con el permiso ya dado no vuelve a preguntar', async () => {
    getPermission.mockResolvedValue(permission(true, true));

    await expect(ensureCameraAccess()).resolves.toBe('granted');
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it('sin permiso y pudiendo preguntar, pregunta y devuelve lo que responda la persona', async () => {
    getPermission.mockResolvedValue(permission(false, true));
    requestPermission.mockResolvedValueOnce(permission(true, true));
    await expect(ensureCameraAccess()).resolves.toBe('granted');

    requestPermission.mockResolvedValueOnce(permission(false, true));
    await expect(ensureCameraAccess()).resolves.toBe('denied');
    expect(requestPermission).toHaveBeenCalledTimes(2);
  });

  it('si al preguntar la persona marca «no volver a preguntar», queda bloqueado', async () => {
    getPermission.mockResolvedValue(permission(false, true));
    requestPermission.mockResolvedValue(permission(false, false));

    await expect(ensureCameraAccess()).resolves.toBe('blocked');
  });

  it('si el sistema ya no deja preguntar, no abre el diálogo y dice bloqueado', async () => {
    getPermission.mockResolvedValue(permission(false, false));

    await expect(ensureCameraAccess()).resolves.toBe('blocked');
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it('un fallo del módulo es `photo_unavailable` y no arrastra su mensaje', async () => {
    getPermission.mockRejectedValue(new Error('/data/user/0/secreto'));

    const error = await ensureCameraAccess().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('photo_unavailable');
    expect(JSON.stringify((error as AppError).cause)).not.toContain('secreto');
  });
});

describe('pickPhoto', () => {
  const asset = { uri: 'file:///cache/ImagePicker/a.jpg', width: 4000, height: 3000 };

  it('abre la cámara sin editar, sin recodificar y sin pedir los metadatos', async () => {
    launchCamera.mockResolvedValue({ canceled: false, assets: [asset as never] });

    await expect(pickPhoto('camera')).resolves.toEqual(asset);
    expect(launchCamera).toHaveBeenCalledWith({
      mediaTypes: ['images'],
      allowsEditing: false,
      allowsMultipleSelection: false,
      quality: 1,
      exif: false,
    });
    expect(launchLibrary).not.toHaveBeenCalled();
  });

  it('abre la galería con las mismas opciones', async () => {
    launchLibrary.mockResolvedValue({ canceled: false, assets: [asset as never] });

    await expect(pickPhoto('library')).resolves.toEqual(asset);
    expect(launchLibrary).toHaveBeenCalledWith(
      expect.objectContaining({ mediaTypes: ['images'], quality: 1, exif: false }),
    );
    expect(launchCamera).not.toHaveBeenCalled();
  });

  it('solo devuelve lo necesario de la foto: ni sus metadatos ni su nombre', async () => {
    launchLibrary.mockResolvedValue({
      canceled: false,
      assets: [{ ...asset, exif: { GPSLatitude: 40.4 }, fileName: 'IMG_1.jpg' } as never],
    });

    await expect(pickPhoto('library')).resolves.toStrictEqual(asset);
  });

  it('volverse atrás sin elegir da null', async () => {
    launchCamera.mockResolvedValue({ canceled: true, assets: null });

    await expect(pickPhoto('camera')).resolves.toBeNull();
  });

  it('un resultado sin fotos tampoco es una foto', async () => {
    launchLibrary.mockResolvedValue({ canceled: false, assets: [] });

    await expect(pickPhoto('library')).resolves.toBeNull();
  });

  it('un fallo al abrir es `photo_unavailable`', async () => {
    launchCamera.mockRejectedValue(new Error('boom'));

    await expect(pickPhoto('camera')).rejects.toMatchObject({ code: 'photo_unavailable' });
  });
});

describe('openPhotoEncoder', () => {
  const picked = { uri: 'file:///cache/ImagePicker/a.jpg', width: 4000, height: 3000 };

  function fakeManipulator() {
    const image = {
      saveAsync: jest.fn(() =>
        Promise.resolve({ uri: `${CACHE}ImageManipulator/q.jpg`, width: 1600, height: 1200 }),
      ),
      release: jest.fn(),
    };
    const context = { renderAsync: jest.fn(() => Promise.resolve(image)), release: jest.fn() };
    manipulate.mockReturnValue(context as never);
    return { image, context };
  }

  it('carga la foto reducida al cargar (el lado mayor no pasa del tope) y la codifica en JPEG con la calidad pedida', async () => {
    const { image } = fakeManipulator();
    FileMock.mockImplementation(() => ({ size: 321_000 }) as never);

    const encoder = await openPhotoEncoder(picked, 1600);
    const saved = await encoder.save(0.7);

    expect(manipulate).toHaveBeenCalledWith(picked.uri, { maxWidth: 1600, maxHeight: 1600 });
    expect(image.saveAsync).toHaveBeenCalledWith({ format: 'jpeg', compress: 0.7 });
    expect(saved).toEqual({
      uri: `${CACHE}ImageManipulator/q.jpg`,
      width: 1600,
      height: 1200,
      bytes: 321_000,
    });
  });

  it('se puede guardar varias veces con otra calidad sin volver a cargar la foto', async () => {
    const { context, image } = fakeManipulator();
    FileMock.mockImplementation(() => ({ size: 1 }) as never);

    const encoder = await openPhotoEncoder(picked, 1600);
    await encoder.save(0.8);
    await encoder.save(0.5);

    expect(context.renderAsync).toHaveBeenCalledTimes(1);
    expect(image.saveAsync).toHaveBeenCalledTimes(2);
  });

  it('`close` libera la imagen y su contexto', async () => {
    const { context, image } = fakeManipulator();

    const encoder = await openPhotoEncoder(picked, 1600);
    encoder.close();

    expect(image.release).toHaveBeenCalledTimes(1);
    expect(context.release).toHaveBeenCalledTimes(1);
  });

  it('si la foto no se puede cargar, libera el contexto y falla con `photo_processing_failed`', async () => {
    const context = {
      renderAsync: jest.fn(() => Promise.reject(new Error('oom'))),
      release: jest.fn(),
    };
    manipulate.mockReturnValue(context as never);

    await expect(openPhotoEncoder(picked, 1600)).rejects.toMatchObject({
      code: 'photo_processing_failed',
    });
    expect(context.release).toHaveBeenCalledTimes(1);
  });

  it('si guardar falla, falla con `photo_processing_failed`', async () => {
    const { image } = fakeManipulator();
    image.saveAsync.mockRejectedValue(new Error('disk full'));

    const encoder = await openPhotoEncoder(picked, 1600);
    await expect(encoder.save(0.8)).rejects.toMatchObject({ code: 'photo_processing_failed' });
  });
});

describe('deletePhotoFile', () => {
  it('borra un fichero de la caché de la app', () => {
    const remove = jest.fn();
    FileMock.mockImplementation(() => ({ exists: true, delete: remove }) as never);

    deletePhotoFile(`${CACHE}ImagePicker/a.jpg`);

    expect(FileMock).toHaveBeenCalledWith(`${CACHE}ImagePicker/a.jpg`);
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('no toca lo que está fuera de la caché: una foto de la galería es de la persona', () => {
    deletePhotoFile('content://media/external/images/media/42');
    deletePhotoFile('file:///storage/emulated/0/DCIM/Camera/IMG_1.jpg');

    expect(FileMock).not.toHaveBeenCalled();
  });

  it('un fichero que ya no existe no es un fallo', () => {
    const remove = jest.fn();
    FileMock.mockImplementation(() => ({ exists: false, delete: remove }) as never);

    deletePhotoFile(`${CACHE}ImagePicker/a.jpg`);

    expect(remove).not.toHaveBeenCalled();
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('si borrar falla, lo anota y sigue', () => {
    FileMock.mockImplementation(() => {
      throw new Error('denied');
    });

    expect(() => {
      deletePhotoFile(`${CACHE}ImagePicker/a.jpg`);
    }).not.toThrow();
    expect(logger.warn).toHaveBeenCalledWith('media.delete_failed', expect.any(Error));
  });

  it('la caché que mira es la de `Paths.cache`', () => {
    expect(Paths.cache.uri).toBe(CACHE);
  });
});

describe('openAppSettings', () => {
  it('abre los ajustes de la app', async () => {
    const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue(undefined);

    await openAppSettings();

    expect(open).toHaveBeenCalledTimes(1);
  });
});
