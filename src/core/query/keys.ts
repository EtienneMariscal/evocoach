/** Lo que puede ir en una clave: valores simples y objetos planos, que TanStack Query compara por contenido. */
export type QueryKeyPart =
  | string
  | number
  | boolean
  | null
  | { readonly [key: string]: QueryKeyPart | undefined }
  | readonly QueryKeyPart[];

/**
 * La familia de claves de consulta de una feature (ADR 0023). Toda clave de datos de una persona es
 * `[feature, cuenta, recurso, ...parámetros]`:
 *
 *   - la feature va PRIMERO: `invalidateQueries({ queryKey: keys.all })` invalida todo lo de la feature;
 *   - la cuenta va SEGUNDA: `keys.user(userId)` invalida lo de una cuenta, y los datos de dos cuentas nunca comparten consulta
 *     aunque pidan lo mismo (cambiar de cuenta no enseña lo de la anterior, ni siquiera un instante);
 *   - cada nivel es prefijo del siguiente, que es lo que TanStack Query usa para invalidar y buscar.
 *
 * Cada feature crea la suya una vez (`const plansKeys = userQueryKeys('plans')`) y sus hooks la usan: nada de arrays escritos
 * a mano en las pantallas. Una clave NUNCA llega al registro de fallos (puede llevar identificadores).
 */
export function userQueryKeys<const Feature extends string>(feature: Feature) {
  return {
    /** Todo lo de la feature, de cualquier cuenta. */
    all: [feature] as const,
    /** Todo lo de la feature para una cuenta. */
    user: (userId: string) => [feature, userId] as const,
    /** Una consulta concreta de una cuenta. */
    scoped: <const Params extends readonly QueryKeyPart[]>(
      userId: string,
      resource: string,
      ...params: Params
    ) => [feature, userId, resource, ...params] as const,
  };
}
