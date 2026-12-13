import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import {
  getCameraPermissionsAsync,
  launchCameraAsync,
  launchImageLibraryAsync,
  requestCameraPermissionsAsync,
  type ImagePickerOptions,
  type ImagePickerResult,
} from 'expo-image-picker';
import { Linking } from 'react-native';

import { AppError, type AppErrorCause } from '@/core/errors';
import { logger } from '@/core/logging';

/**
 * El adaptador de las fotos del dispositivo (T7.1, ADR 0058): la cámara, el selector de la galería y el recodificado a JPEG, tras
 * una puerta que NO sabe qué es una foto de progreso (los topes y el orden de intentos los pone `features/photos`). Es el único
 * fichero que importa `expo-image-picker`, `expo-image-manipulator` y `expo-file-system`; `domain/`, `hooks/` y `data/` no los
 * importan directamente (CLAUDE.md). Sin variante web: la web es la landing (ADR 0019).
 *
 * Lo que garantiza, leído del código nativo de Android de cada módulo (la documentación no lo dice):
 *   - la galería es el selector de fotos del sistema (`PickVisualMedia`): no pide permiso de lectura de archivos;
 *   - el recodificado carga la imagen con la orientación EXIF ya aplicada, la reduce al cargar (no pasa por memoria a tamaño
 *     completo) y escribe el JPEG con `Bitmap.compress`, que NO escribe metadatos: sin ubicación ni datos de la cámara.
 */

/** De dónde sale la foto. */
export type PhotoSource = 'camera' | 'library';

/** Cómo está el permiso de la cámara: `denied` (se puede volver a pedir) o `blocked` (solo desde los ajustes del móvil). */
export type CameraAccess = 'granted' | 'denied' | 'blocked';

/** Una foto elegida o hecha, tal como la entrega el sistema (con sus metadatos y a tamaño completo): hay que recodificarla. */
export type PickedPhoto = { readonly uri: string; readonly width: number; readonly height: number };

/** Un JPEG ya recodificado: sus dimensiones y lo que pesa en el disco. */
export type EncodedPhoto = PickedPhoto & { readonly bytes: number };

/**
 * Una imagen cargada y lista para guardarla las veces que haga falta con otra calidad (sin volver a decodificarla). `close` la
 * libera de la memoria: hay que llamarla siempre.
 */
export type PhotoEncoder = {
  readonly save: (quality: number) => Promise<EncodedPhoto>;
  readonly close: () => void;
};

// Calidad 1 y sin EXIF: el selector no recodifica (lo hace `openPhotoEncoder`) y no devuelve los metadatos en el resultado.
const PICK_OPTIONS: ImagePickerOptions = {
  mediaTypes: ['images'],
  allowsEditing: false,
  allowsMultipleSelection: false,
  quality: 1,
  exif: false,
};

/** De un fallo de un módulo nativo solo se guarda su clase: el mensaje puede llevar rutas del dispositivo. */
function causeOf(error: unknown): AppErrorCause {
  return { source: 'unknown', name: error instanceof Error ? error.name : undefined };
}

/**
 * Pide el permiso de la cámara en el momento de hacer la foto (la pantalla ya ha dicho para qué). Si el sistema ya no deja
 * preguntar (se denegó con «no volver a preguntar»), no intenta el diálogo: dice `blocked` y la pantalla manda a los ajustes.
 */
export async function ensureCameraAccess(): Promise<CameraAccess> {
  try {
    const current = await getCameraPermissionsAsync();
    if (current.granted) {
      return 'granted';
    }
    if (!current.canAskAgain) {
      return 'blocked';
    }
    const response = await requestCameraPermissionsAsync();
    if (response.granted) {
      return 'granted';
    }
    return response.canAskAgain ? 'denied' : 'blocked';
  } catch (error) {
    throw new AppError('photo_unavailable', causeOf(error));
  }
}

/** Abre la cámara o la galería. `null` si la persona se vuelve atrás sin elegir nada. */
export async function pickPhoto(source: PhotoSource): Promise<PickedPhoto | null> {
  let result: ImagePickerResult;
  try {
    result =
      source === 'camera'
        ? await launchCameraAsync(PICK_OPTIONS)
        : await launchImageLibraryAsync(PICK_OPTIONS);
  } catch (error) {
    throw new AppError('photo_unavailable', causeOf(error));
  }
  const asset = result.canceled ? undefined : result.assets[0];
  return asset === undefined ? null : { uri: asset.uri, width: asset.width, height: asset.height };
}

/**
 * Carga la foto (reducida al cargar para que su lado mayor no pase de `maxEdge`, sin deformarla) y devuelve el codificador. Cada
 * `save` escribe un fichero JPEG nuevo en la caché de la app: quien lo pida borra los que descarta (`deletePhotoFile`).
 */
export async function openPhotoEncoder(photo: PickedPhoto, maxEdge: number): Promise<PhotoEncoder> {
  const context = ImageManipulator.manipulate(photo.uri, { maxWidth: maxEdge, maxHeight: maxEdge });
  try {
    const image = await context.renderAsync();
    return {
      save: async (quality) => {
        try {
          const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: quality });
          return {
            uri: saved.uri,
            width: saved.width,
            height: saved.height,
            bytes: new File(saved.uri).size,
          };
        } catch (error) {
          throw new AppError('photo_processing_failed', causeOf(error));
        }
      },
      close: () => {
        image.release();
        context.release();
      },
    };
  } catch (error) {
    context.release();
    throw new AppError('photo_processing_failed', causeOf(error));
  }
}

/**
 * Borra un fichero de foto de la caché de la app (la original que dejó el selector, un intento descartado, la foto que se
 * abandona): una foto con ubicación no puede quedarse suelta. NUNCA toca lo que está fuera de la caché (una `content://` del
 * selector de la galería es de la persona). Si falla, solo lo anota: no es motivo para romper el flujo.
 */
export function deletePhotoFile(uri: string): void {
  if (!uri.startsWith(Paths.cache.uri)) {
    return;
  }
  try {
    const file = new File(uri);
    if (file.exists) {
      file.delete();
    }
  } catch (error) {
    logger.warn('media.delete_failed', error);
  }
}

/** Abre los ajustes de la app en el móvil: es donde se desbloquea un permiso denegado para siempre. */
export function openAppSettings(): Promise<void> {
  return Linking.openSettings();
}
