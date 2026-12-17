/**
 * El panel del profesional (T8.3, ADR 0071). TypeScript puro. Cada fila es un cliente con vínculo activo tal como lo devuelve la
 * RPC `get_dashboard` (T8.2, ADR 0070), que ya la entrega ORDENADA por riesgo: aquí no se vuelve a ordenar, solo se filtra y se
 * resume, y el filtro conserva el orden.
 */

/** Cuántas filas devuelve como máximo `get_dashboard` (su `limit`): con tantas, puede haber clientes que no entran. */
export const DASHBOARD_LIMIT = 500;

/**
 * El vocabulario cerrado de banderas de la RPC, en el orden en que las entrega. Una bandera que este código no conozca (un servidor
 * más nuevo que la app) se descarta al leer (`isDashboardFlag`): no rompe el panel.
 */
export const DASHBOARD_FLAGS = [
  'inactive',
  'low_adherence',
  'checkin_overdue',
  'checkin_to_review',
] as const;
export type DashboardFlag = (typeof DASHBOARD_FLAGS)[number];

export function isDashboardFlag(value: string): value is DashboardFlag {
  return (DASHBOARD_FLAGS as readonly string[]).includes(value);
}

export type DashboardRow = {
  readonly clientId: string;
  /** El nombre del perfil; sin nombre se enseña un texto de relleno. */
  readonly fullName: string | null;
  /** Instante ISO-8601 en UTC: cuándo empezó el vínculo. */
  readonly linkStartedAt: string;
  /** Instante ISO-8601 de lo último que registró el cliente, o `null` si aún no ha registrado nada. */
  readonly lastActivityAt: string | null;
  /** Días de calendario sin actividad en la zona del CLIENTE (desde el inicio del vínculo si nunca registró nada). Nunca negativo. */
  readonly daysInactive: number;
  /** Porcentaje entero de los siete días que acaban ayer (T8.1), o `null` si no hay nada planificado que puntuar. */
  readonly adherence7d: number | null;
  readonly adherenceComputedAt: string | null;
  readonly lastCheckinAt: string | null;
  /** Check-ins enviados que el profesional aún no ha revisado. */
  readonly checkinsToReview: number;
  /** Check-ins con fecha pasada que el cliente aún no ha contestado. */
  readonly checkinsOverdue: number;
  readonly flags: readonly DashboardFlag[];
};

/** Los filtros de la lista: todos, por bandera, y «check-ins» que junta los dos avisos de check-in. */
export const DASHBOARD_FILTERS = ['all', 'inactive', 'low_adherence', 'checkins'] as const;
export type DashboardFilter = (typeof DASHBOARD_FILTERS)[number];

export function matchesFilter(row: DashboardRow, filter: DashboardFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'inactive':
      return row.flags.includes('inactive');
    case 'low_adherence':
      return row.flags.includes('low_adherence');
    case 'checkins':
      return row.flags.includes('checkin_overdue') || row.flags.includes('checkin_to_review');
  }
}

/** Las filas que cumplen el filtro, en el mismo orden (el del servidor). */
export function filterRows(
  rows: readonly DashboardRow[],
  filter: DashboardFilter,
): readonly DashboardRow[] {
  return filter === 'all' ? rows : rows.filter((row) => matchesFilter(row, filter));
}

/** Cuántos clientes cumple cada filtro (para enseñarlo en el propio botón). */
export function countByFilter(rows: readonly DashboardRow[]): Record<DashboardFilter, number> {
  return {
    all: rows.length,
    inactive: filterRows(rows, 'inactive').length,
    low_adherence: filterRows(rows, 'low_adherence').length,
    checkins: filterRows(rows, 'checkins').length,
  };
}

export type DashboardSummary = {
  readonly clients: number;
  /** Clientes con la bandera `inactive`. */
  readonly inactive: number;
  /** Check-ins enviados por revisar, sumados de todos los clientes (no clientes con alguno). */
  readonly checkinsToReview: number;
  /** Media de la adherencia de los clientes que la tienen (entero, el .5 sube), o `null` si ninguno la tiene. */
  readonly adherenceAverage: number | null;
  /** Cuántos clientes entran en esa media: un cliente sin adherencia no cuenta como 0 %. */
  readonly adherenceSample: number;
};

/**
 * Los números de arriba del panel, de las filas que hay (con el tope de `DASHBOARD_LIMIT`, son las 500 de más riesgo: la media no
 * es la de toda la cartera si esta es mayor).
 */
export function summarize(rows: readonly DashboardRow[]): DashboardSummary {
  let inactive = 0;
  let checkinsToReview = 0;
  let adherenceSum = 0;
  let adherenceSample = 0;
  for (const row of rows) {
    if (row.flags.includes('inactive')) {
      inactive += 1;
    }
    checkinsToReview += row.checkinsToReview;
    if (row.adherence7d !== null) {
      adherenceSum += row.adherence7d;
      adherenceSample += 1;
    }
  }
  return {
    clients: rows.length,
    inactive,
    checkinsToReview,
    adherenceAverage: adherenceSample === 0 ? null : Math.round(adherenceSum / adherenceSample),
    adherenceSample,
  };
}

/**
 * Qué decir de la actividad de un cliente. Con actividad, por los días de calendario desde la última; sin ella (`never`), los días
 * son los que lleva vinculado (0 = se vinculó hoy).
 */
export type ActivityStatus =
  | { readonly kind: 'today' }
  | { readonly kind: 'yesterday' }
  | { readonly kind: 'days'; readonly days: number }
  | { readonly kind: 'neverToday' }
  | { readonly kind: 'never'; readonly days: number };

export function activityStatus(row: DashboardRow): ActivityStatus {
  if (row.lastActivityAt === null) {
    return row.daysInactive <= 0
      ? { kind: 'neverToday' }
      : { kind: 'never', days: row.daysInactive };
  }
  if (row.daysInactive <= 0) {
    return { kind: 'today' };
  }
  return row.daysInactive === 1 ? { kind: 'yesterday' } : { kind: 'days', days: row.daysInactive };
}
