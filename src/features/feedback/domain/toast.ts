import type { ErrorMessageKey } from '@/core/errors';

/**
 * Un aviso breve de un error recuperable (sin red, un fallo del servidor): sale encima de la pantalla sin quitarla de en
 * medio. Solo lleva la CLAVE del texto (`errors:<código>`), nunca texto libre: así ningún aviso puede traer un mensaje del
 * servidor ni un dato de salud (CLAUDE.md, regla 4).
 */
export type Toast = {
  /** Cambia con cada aviso, aunque el texto sea el mismo: así el temporizador empieza de nuevo. */
  readonly id: number;
  readonly messageKey: ErrorMessageKey;
  /** Repetir lo que falló. Solo se ofrece cuando repetir puede salir bien. */
  readonly onRetry?: () => void;
};

/**
 * Cuánto está a la vista un aviso sin acción. Es largo a propósito: un lector de pantalla tarda en leerlo y una persona con
 * poca visión o con movilidad reducida tarda en llegar al botón (WCAG 2.2.1, tiempo ajustable).
 */
export const TOAST_DURATION_MS = 8000;

/** Cuánto dura a la vista; `null` = hasta que se cierre (pide una acción y nadie debe perdérsela por mirar a otro lado). */
export function toastDuration(toast: Toast): number | null {
  return toast.onRetry === undefined ? TOAST_DURATION_MS : null;
}
