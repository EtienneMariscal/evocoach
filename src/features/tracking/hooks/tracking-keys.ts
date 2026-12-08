import { userQueryKeys } from '@/core/query';

import type { MeasurementType } from '../domain/measurements';

/** La familia de claves del seguimiento (ADR 0023): `['tracking', cuenta, recurso, ...parámetros]`. */
export const trackingKeys = userQueryKeys('tracking');

/** El historial de peso de la cuenta (T5.6). Cuelga de la cuenta: cambiar de cuenta no enseña los pesos de la anterior. */
export const weightHistoryKey = (userId: string) => trackingKeys.scoped(userId, 'weight');

/** La clave de la escritura de «guardar peso». */
export const saveWeightKey = (userId: string) => trackingKeys.scoped(userId, 'save-weight');

/**
 * TODAS las medidas de la cuenta (T5.7): la familia de la que cuelga el historial de cada tipo. Invalidar esta clave relee los tipos
 * que se están viendo (los demás quedan obsoletos y se releen al abrirse).
 */
export const measurementsKey = (userId: string) => trackingKeys.scoped(userId, 'measurements');

/** El historial de UN tipo de medida de la cuenta (T5.7). */
export const measurementHistoryKey = (userId: string, type: MeasurementType) =>
  trackingKeys.scoped(userId, 'measurements', type);

/** La clave de la escritura de «guardar medida». */
export const saveMeasurementKey = (userId: string) =>
  trackingKeys.scoped(userId, 'save-measurement');
