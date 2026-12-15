import { userQueryKeys } from '@/core/query';

/** Las claves de las consultas de fotos: `['photos', cuenta, recurso, …]`. */
export const photosKeys = userQueryKeys('photos');

export const photoConsentKey = (userId: string) => photosKeys.scoped(userId, 'consent');

/** La lista de fotos de la cuenta (T7.4). */
export const photoListKey = (userId: string) => photosKeys.scoped(userId, 'list');

/** La URL firmada de UNA foto (T7.4): no se guarda en disco (`meta.persist: false`). */
export const photoUrlKey = (userId: string, photoId: string) =>
  photosKeys.scoped(userId, 'url', photoId);
