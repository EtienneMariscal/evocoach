import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert } from 'react-native';

import { AppError } from '@/core/errors';
import { useTranslation } from '@/core/i18n';
import { useSessionUser } from '@/features/auth';
import { useToast } from '@/features/feedback';

import { photosRepository } from '../data/photos-repository';
import type { ProgressPhoto } from '../domain/photo-gallery';
import { photoListKey, photoUrlKey } from './photos-keys';

/**
 * Borrar una foto (T7.4): el archivo y la fila (`photosRepository.remove`). Al confirmar el servidor, la foto sale de la lista sin
 * esperar a la relectura y se olvida su URL; después se vuelve a leer SIEMPRE, también si falla (puede haberse borrado el archivo y
 * no la fila). Los fallos son `AppError`: los muestra quien llama.
 */
export function useDeletePhoto() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (photoId: string) => {
      if (userId === undefined) {
        throw new AppError('auth');
      }
      await photosRepository.remove({ clientId: userId, photoId });
    },
    onSuccess: (_data, photoId) => {
      if (userId !== undefined) {
        queryClient.setQueryData<readonly ProgressPhoto[]>(photoListKey(userId), (current) =>
          current?.filter((photo) => photo.id !== photoId),
        );
        queryClient.removeQueries({ queryKey: photoUrlKey(userId, photoId) });
      }
    },
    onSettled: async () => {
      if (userId !== undefined) {
        await queryClient.invalidateQueries({ queryKey: photoListKey(userId) });
      }
    },
  });
}

/**
 * El flujo de borrar una foto (T7.4, ADR 0061): `confirm` abre la confirmación nativa (el borrado no se deshace: el archivo se
 * va de la cuenta) y, al confirmar, borra. Un fallo se avisa con el texto de su código (con «Reintentar» si es pasajero: repite sin
 * volver a preguntar). `onDeleted` corre cuando el servidor confirmó y la pantalla sigue ahí (para volver a la galería).
 * Solo hay un borrado a la vez: mientras `pendingPhotoId` no sea `null`, quien pinta los botones debe tenerlos desactivados.
 */
export function useDeletePhotoFlow(onDeleted?: () => void) {
  const { t } = useTranslation(['photos']);
  const { showError } = useToast();
  const deletion = useDeletePhoto();

  const run = (photoId: string) => {
    deletion.mutate(photoId, {
      onSuccess: () => {
        onDeleted?.();
      },
      onError: (error) => {
        showError(error, {
          onRetry: () => {
            run(photoId);
          },
        });
      },
    });
  };

  const confirm = (photoId: string) => {
    Alert.alert(t('photos:detail.confirm.title'), t('photos:detail.confirm.message'), [
      { text: t('photos:detail.confirm.cancel'), style: 'cancel' },
      {
        text: t('photos:detail.confirm.confirm'),
        style: 'destructive',
        onPress: () => {
          run(photoId);
        },
      },
    ]);
  };

  return {
    confirm,
    /** La foto que se está borrando ahora, o `null`. */
    pendingPhotoId: deletion.isPending ? deletion.variables : null,
  };
}
