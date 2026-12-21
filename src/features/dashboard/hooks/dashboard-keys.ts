import { userQueryKeys } from '@/core/query';

const dashboardKeys = userQueryKeys('dashboard');

/** La clave del panel de un profesional (por cuenta: no se mezcla con la de otra, ADR 0023). */
export const dashboardKey = (userId: string) => dashboardKeys.scoped(userId, 'rows');

/** La clave del umbral de inactividad guardado de un profesional (T8.4). */
export const inactivityThresholdKey = (userId: string) =>
  dashboardKeys.scoped(userId, 'inactivity-threshold');
