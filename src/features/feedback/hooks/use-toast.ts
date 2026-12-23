import { useToastStore } from './toast-store';

/**
 * Para avisar de un error recuperable desde una pantalla o un hook: `showError(error)` enseña el texto del código del error
 * (nunca el mensaje del servidor) y, con `onRetry` y un error que puede salir bien al repetir, el botón «Reintentar». El
 * aviso lo pinta `ToastHost`, montado en la raíz de la app.
 */
export function useToast() {
  const showError = useToastStore((state) => state.show);
  const dismiss = useToastStore((state) => state.dismiss);
  const dismissRetry = useToastStore((state) => state.dismissRetry);
  return { showError, dismiss, dismissRetry };
}
