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

/**
 * TODO lo que el PROFESIONAL lee del seguimiento de UN cliente (T5.10): cuelga de la cuenta del profesional y del id del cliente,
 * y no del `weight` ni de `measurements` de arriba (esos son del propio cliente): así una lectura ajena nunca pisa ni se mezcla
 * con las del cliente, y cambiar de cuenta o de cliente no enseña lo del anterior. Es el prefijo con el que se relee al volver.
 */
export const clientTrackingKey = (proId: string, clientId: string) =>
  trackingKeys.scoped(proId, 'client', clientId);

/** El historial de peso de un cliente, leído por su profesional (T5.10). */
export const clientWeightKey = (proId: string, clientId: string) =>
  trackingKeys.scoped(proId, 'client', clientId, 'weight');

/** Las últimas medidas de un cliente, de todos los tipos, leídas por su profesional (ADR 0108). */
export const clientRecentMeasurementsKey = (proId: string, clientId: string) =>
  trackingKeys.scoped(proId, 'client', clientId, 'recent-measurements');

/** El historial de UN tipo de medida de un cliente, leído por su profesional (T5.10). */
export const clientMeasurementHistoryKey = (
  proId: string,
  clientId: string,
  type: MeasurementType,
) => trackingKeys.scoped(proId, 'client', clientId, 'measurements', type);
