import Constants from 'expo-constants';
import * as Updates from 'expo-updates';

/**
 * Qué código está corriendo: la versión de la app (`expo.version`) y, en una build publicada, el id de la actualización (ADR 0088: una
 * actualización sin build cambia el código pero no la versión). Sirve para que lo que se guarda en el dispositivo con una forma de datos no se
 * lea con otra: la caché de consultas persistida (T6.7) lo lleva en su `buster` y cada actualización empieza de cero. Sin versión (no
 * debería pasar), `unknown`.
 */
export function readAppVersion(): string {
  const raw: unknown = Constants.expoConfig?.version;
  const version = typeof raw === 'string' && raw.length > 0 ? raw : 'unknown';
  return Updates.updateId === null ? version : `${version}+${Updates.updateId}`;
}
