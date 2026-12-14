import { userQueryKeys } from '@/core/query';

/** Las claves de las consultas de fotos: `['photos', cuenta, recurso, …]`. */
export const photosKeys = userQueryKeys('photos');

export const photoConsentKey = (userId: string) => photosKeys.scoped(userId, 'consent');
