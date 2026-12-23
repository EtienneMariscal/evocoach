import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import { AppError } from '@/core/errors';
import { UploadCancelledError } from '@/core/supabase/upload-cancelled-error';
import { uuidv7 } from '@/core/utils/uuid';
import { useSessionUser } from '@/features/auth';

import { photosRepository } from '../data/photos-repository';
import type { PhotoDetails } from '../domain/photo-form';
import { uploadPercent, type PreparedPhoto } from '../domain/photo-rules';
import { photoConsentKey, photoListKey } from './photos-keys';

/** Cómo va guardarse la foto: nada en marcha, subiéndose o ya guardada. */
export type PhotoUploadStatus = 'idle' | 'uploading' | 'saved';

type Variables = { readonly photo: PreparedPhoto; readonly details: PhotoDetails };

/**
 * Guardar la foto preparada en la cuenta, con su progreso (T7.2, ADR 0059). El id de la foto se fija la primera vez que se guarda
 * ESA foto y no cambia al reintentar (así un reintento no duplica nada: ver `photosRepository`); otra foto, otro id. `save` LANZA
 * el `AppError` del fallo (la pantalla enseña el aviso con «Reintentar», aunque llegue ya fuera de ella) y devuelve `false` si se
 * canceló (al salir de la pantalla se cancela la subida: el fichero se va a borrar, y quien se fue no quiere un aviso).
 * `reset` deja el hook listo para otra foto.
 */
export function usePhotoUpload() {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  const [percent, setPercent] = useState(0);
  const [saved, setSaved] = useState(false);
  const identity = useRef<{ readonly uri: string; readonly id: string } | null>(null);
  const controller = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      controller.current?.abort();
    },
    [],
  );

  const mutation = useMutation({
    mutationFn: async ({ photo, details }: Variables) => {
      if (userId === undefined) {
        throw new AppError('auth');
      }
      if (identity.current?.uri !== photo.uri) {
        identity.current = { uri: photo.uri, id: uuidv7() };
      }
      const abort = new AbortController();
      controller.current = abort;
      setPercent(0);
      try {
        await photosRepository.save({
          clientId: userId,
          photoId: identity.current.id,
          photo,
          details,
          signal: abort.signal,
          onProgress: ({ sentBytes, totalBytes }) => {
            setPercent(uploadPercent(sentBytes, totalBytes));
          },
        });
      } finally {
        controller.current = null;
      }
    },
    // La galería (T7.4) ya no está al día: la foto nueva tiene que salir en ella. Sin esperar a la relectura: guardar ya terminó.
    onSuccess: () => {
      if (userId !== undefined) {
        void queryClient.invalidateQueries({ queryKey: photoListKey(userId) });
      }
    },
    // El permiso se retiró desde otro sitio y aquí se creía dado: al releerlo, la pantalla vuelve a pedirlo en vez de dejar un «Guardar» inútil.
    onError: (error) => {
      if (userId !== undefined && error instanceof AppError && error.code === 'consent_missing') {
        void queryClient.invalidateQueries({ queryKey: photoConsentKey(userId) });
      }
    },
  });

  const { mutateAsync } = mutation;
  const save = useCallback(
    async (photo: PreparedPhoto, details: PhotoDetails): Promise<boolean> => {
      try {
        await mutateAsync({ photo, details });
      } catch (error) {
        if (error instanceof UploadCancelledError) {
          return false;
        }
        throw error;
      }
      setSaved(true);
      return true;
    },
    [mutateAsync],
  );

  const reset = useCallback(() => {
    identity.current = null;
    setSaved(false);
    setPercent(0);
  }, []);

  let status: PhotoUploadStatus = 'idle';
  if (mutation.isPending) {
    status = 'uploading';
  } else if (saved) {
    status = 'saved';
  }
  return { status, percent, save, reset };
}
