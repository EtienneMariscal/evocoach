import Constants from 'expo-constants';

/**
 * La versión de la app de esta compilación (`expo.version` de `app.json`, que `app.config.ts` conserva). Sirve para que lo que se
 * guarda en el dispositivo con una forma de datos no se lea con otra: la caché de consultas persistida (T6.7) la lleva en su
 * `buster` y cada actualización empieza de cero. Sin ella (no debería pasar), `unknown`: una versión que nunca coincide con una
 * guardada por otra build con versión.
 */
export function readAppVersion(): string {
  const raw: unknown = Constants.expoConfig?.version;
  return typeof raw === 'string' && raw.length > 0 ? raw : 'unknown';
}
