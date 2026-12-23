import { clearLastNotificationResponse, useLastNotificationResponse } from 'expo-notifications';
import { useMemo } from 'react';

/**
 * El aviso que la persona acaba de PULSAR (T8.11, ADR 0080), tras una puerta que no sabe a dónde lleva. Lo que garantiza, de la
 * documentación de Expo (SDK 58) y del código del módulo instalado:
 *   - el módulo nativo recuerda la última pulsación aunque nadie la esté escuchando: vale igual si el aviso ha ABIERTO la app, y se puede
 *     leer más tarde (al terminar de cargar, o después de iniciar sesión);
 *   - la recuerda hasta que se le dice que la olvide: sin `clearNotificationTap` volvería a salir al montar otra vez la pantalla, y una segunda
 *     pulsación del mismo recordatorio (que se repite con el mismo identificador) no se vería.
 * La app no pone botones en sus avisos: cualquier respuesta es una pulsación.
 */
export type NotificationTap = {
  /** Los datos que lleva el aviso, sin comprobar: vienen de fuera. */
  readonly data: unknown;
};

/** La última pulsación sin atender, o `null`. El mismo objeto mientras no haya otra. */
export function useNotificationTap(): NotificationTap | null {
  const response = useLastNotificationResponse();
  return useMemo(
    () => (response ? { data: response.notification.request.content.data } : null),
    [response],
  );
}

/** Olvida la pulsación: ya se ha atendido. */
export function clearNotificationTap(): void {
  clearLastNotificationResponse();
}
