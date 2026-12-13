import { useMutation } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';

import { photoCapture } from '../data/photo-capture';
import type { PhotoSource, PreparedPhoto } from '../domain/photo-rules';

/** Por qué no hay acceso a la cámara: se puede volver a preguntar (`denied`) o solo se arregla en los ajustes del móvil (`blocked`). */
export type CameraNotice = 'denied' | 'blocked';

/**
 * La foto que se está preparando en una pantalla (T7.1, ADR 0058): `capture` abre la cámara o la galería y deja la foto lista en
 * `photo`; cada foto nueva borra el fichero de la anterior, `discard` la tira y al salir de la pantalla se borra la que quedara
 * (una foto de salud no se queda suelta en la caché). `capture` LANZA el fallo (no lo guarda en el estado): la pantalla enseña el aviso
 * con «Reintentar» aunque el fallo llegue ya fuera de ella. Solo se prepara una foto a la vez.
 */
export function usePhotoCapture() {
  const [photo, setPhoto] = useState<PreparedPhoto | null>(null);
  const [cameraNotice, setCameraNotice] = useState<CameraNotice | null>(null);
  const held = useRef<PreparedPhoto | null>(null);
  const mounted = useRef(true);
  const mutation = useMutation({
    mutationFn: (source: PhotoSource) => photoCapture.prepare(source),
  });

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (held.current !== null) {
        photoCapture.discard(held.current);
        held.current = null;
      }
    };
  }, []);

  /** Se queda con la foto nueva (o con ninguna) y borra la que se tenía. */
  const hold = useCallback((next: PreparedPhoto | null) => {
    if (held.current !== null) {
      photoCapture.discard(held.current);
    }
    held.current = next;
    setPhoto(next);
  }, []);

  const { mutateAsync } = mutation;
  const capture = useCallback(
    async (source: PhotoSource) => {
      setCameraNotice(null);
      const outcome = await mutateAsync(source);
      if (outcome.kind === 'ready') {
        if (mounted.current) {
          hold(outcome.photo);
        } else {
          // La pantalla se cerró mientras se preparaba: nadie la va a usar.
          photoCapture.discard(outcome.photo);
        }
      } else if (outcome.kind === 'camera_denied' || outcome.kind === 'camera_blocked') {
        setCameraNotice(outcome.kind === 'camera_blocked' ? 'blocked' : 'denied');
      }
    },
    [mutateAsync, hold],
  );

  const discard = useCallback(() => {
    hold(null);
  }, [hold]);

  const openSettings = useCallback(() => photoCapture.openSettings(), []);

  return { photo, cameraNotice, isPending: mutation.isPending, capture, discard, openSettings };
}
