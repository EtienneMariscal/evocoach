import { create } from 'zustand';

import { toAppError } from '@/core/errors';

import type { Toast } from '../domain/toast';

export type ShowToastOptions = {
  /** Repetir lo que falló. Solo se ofrece (botón «Reintentar») si el error es de los que pueden salir bien al repetir. */
  readonly onRetry?: () => void;
};

type ToastState = {
  /** El aviso a la vista. Solo hay uno: uno nuevo sustituye al anterior, así una ráfaga de fallos no apila avisos. */
  readonly toast: Toast | null;
  /** Avisa de un fallo: un `AppError`, un código de la app o lo que lance Supabase (siempre sale el texto de su código). */
  readonly show: (error: unknown, options?: ShowToastOptions) => void;
  /** Cierra el aviso (con `id`, solo si sigue siendo ese: el temporizador de uno viejo no cierra el siguiente). */
  readonly dismiss: (id?: number) => void;
  /** Cierra el aviso si ofrece «Reintentar»: ese botón repetiría la acción de quien lo provocó. */
  readonly dismissRetry: () => void;
};

let lastId = 0;

/** El aviso a la vista (Zustand: se puede avisar desde fuera de React, p. ej. desde la caché de consultas). */
export const useToastStore = create<ToastState>((set) => ({
  toast: null,
  show: (error, options) => {
    const appError = toAppError(error);
    lastId += 1;
    set({
      toast: {
        id: lastId,
        messageKey: appError.userMessageKey,
        ...(appError.retryable && options?.onRetry !== undefined
          ? { onRetry: options.onRetry }
          : null),
      },
    });
  },
  dismiss: (id) => {
    set((state) => (id === undefined || state.toast?.id === id ? { toast: null } : state));
  },
  dismissRetry: () => {
    set((state) => (state.toast?.onRetry === undefined ? state : { toast: null }));
  },
}));
