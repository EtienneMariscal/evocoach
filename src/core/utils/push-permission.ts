/**
 * Cómo está el permiso de los avisos de este dispositivo (T8.5, ADR 0074). TypeScript puro: lo usa el adaptador y lo prueban los tests
 * sin el módulo nativo.
 *   - `undetermined`  aún no se ha preguntado;
 *   - `granted`       se pueden enseñar avisos;
 *   - `denied`        se negó, pero el sistema deja preguntar otra vez (Android 13 deja DOS veces);
 *   - `blocked`       se negó sin posibilidad de preguntar (o los avisos están apagados en los ajustes del móvil): solo se activa desde
 *                     los ajustes del sistema.
 */
export type PushPermission = 'undetermined' | 'granted' | 'denied' | 'blocked';

/** Lo que devuelve `expo-notifications` (`PermissionResponse`), solo lo que hace falta. */
export type PermissionReply = {
  readonly granted: boolean;
  readonly canAskAgain: boolean;
  readonly status: string;
};

export function toPushPermission(reply: PermissionReply): PushPermission {
  if (reply.granted) {
    return 'granted';
  }
  if (reply.status === 'undetermined') {
    return 'undetermined';
  }
  return reply.canAskAgain ? 'denied' : 'blocked';
}
