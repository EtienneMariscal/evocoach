import { userQueryKeys } from '@/core/query';

/** La familia de claves del seguimiento (ADR 0023): `['tracking', cuenta, recurso, ...parámetros]`. */
export const trackingKeys = userQueryKeys('tracking');

/** El historial de peso de la cuenta (T5.6). Cuelga de la cuenta: cambiar de cuenta no enseña los pesos de la anterior. */
export const weightHistoryKey = (userId: string) => trackingKeys.scoped(userId, 'weight');

/** La clave de la escritura de «guardar peso». */
export const saveWeightKey = (userId: string) => trackingKeys.scoped(userId, 'save-weight');
