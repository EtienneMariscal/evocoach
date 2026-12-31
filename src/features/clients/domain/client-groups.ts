import type { ClientSummary } from './client-list';

/** Lo que hace falta del Panel para agrupar: de quién es la fila y si lleva algún aviso. */
export type ClientStatusRow = { readonly clientId: string; readonly flags: readonly string[] };

export type ClientGroup = 'attention' | 'onTrack';

export type ClientListItem<Row extends ClientStatusRow> =
  | { readonly kind: 'header'; readonly group: ClientGroup; readonly count: number }
  | { readonly kind: 'client'; readonly client: ClientSummary; readonly status: Row | null };

/**
 * La lista de clientes en dos grupos (ADR 0106): quienes llevan algún aviso del Panel, en el orden de riesgo del servidor, y el resto en el
 * orden en que llega (por nombre). Qué es un aviso lo decide el servidor: aquí no se repite ninguna regla. Sin las filas del Panel
 * (`null`: leyendo o sin poder leerlas) no se sabe quién necesita atención, así que no hay grupos: salen todos seguidos.
 */
export function groupClients<Row extends ClientStatusRow>(
  clients: readonly ClientSummary[],
  rows: readonly Row[] | null,
): readonly ClientListItem<Row>[] {
  if (rows === null) {
    return clients.map((client) => ({ kind: 'client', client, status: null }));
  }
  const byId = new Map(clients.map((client) => [client.clientId, client]));
  const attention: ClientListItem<Row>[] = [];
  for (const status of rows) {
    const client = byId.get(status.clientId);
    if (client !== undefined && status.flags.length > 0) {
      attention.push({ kind: 'client', client, status });
      byId.delete(status.clientId);
    }
  }
  const statusOf = new Map(rows.map((row) => [row.clientId, row]));
  const onTrack = [...byId.values()].map((client): ClientListItem<Row> => ({
    kind: 'client',
    client,
    status: statusOf.get(client.clientId) ?? null,
  }));
  const group = (name: ClientGroup, items: ClientListItem<Row>[]): ClientListItem<Row>[] =>
    items.length === 0 ? [] : [{ kind: 'header', group: name, count: items.length }, ...items];
  return [...group('attention', attention), ...group('onTrack', onTrack)];
}
