import { userQueryKeys } from '@/core/query';

/** Las claves de las consultas de fotos: `['photos', cuenta, recurso, …]`. */
export const photosKeys = userQueryKeys('photos');

export const photoConsentKey = (userId: string) => photosKeys.scoped(userId, 'consent');

/** La lista de fotos de la cuenta (T7.4). */
export const photoListKey = (userId: string) => photosKeys.scoped(userId, 'list');

/** La URL firmada de UNA foto (T7.4): no se guarda en disco (`meta.persist: false`). */
export const photoUrlKey = (userId: string, photoId: string) =>
  photosKeys.scoped(userId, 'url', photoId);

/** La lista de fotos de UN cliente, vista por su profesional (T7.5): no se guarda en disco (`meta.persist: false`). */
export const clientPhotoListKey = (userId: string, clientId: string) =>
  photosKeys.scoped(userId, 'client-list', clientId);

/** La URL firmada de UNA apertura de una foto de un cliente, vía `photo-access` (T7.5): no se guarda en disco. */
export const photoAccessKey = (userId: string, photoId: string) =>
  photosKeys.scoped(userId, 'access', photoId);
