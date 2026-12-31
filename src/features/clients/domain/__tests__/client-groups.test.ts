import { groupClients } from '../client-groups';
import type { ClientSummary } from '../client-list';

const client = (id: string): ClientSummary => ({
  linkId: `l-${id}`,
  clientId: id,
  fullName: id,
  startedAt: '2026-12-01T10:00:00Z',
});
const row = (clientId: string, ...flags: string[]) => ({ clientId, flags });
const shape = (items: ReturnType<typeof groupClients>) =>
  items.map((item) =>
    item.kind === 'header' ? `${item.group}:${item.count}` : item.client.clientId,
  );
const CLIENTS = ['a', 'b', 'c', 'd'].map(client);

describe('groupClients', () => {
  it('separa a quien lleva algún aviso, en el orden del servidor, del resto por nombre', () => {
    const items = groupClients(CLIENTS, [row('d', 'inactive'), row('b', 'x'), row('c'), row('a')]);
    expect(shape(items)).toEqual(['attention:2', 'd', 'b', 'onTrack:2', 'a', 'c']);
  });

  it('un grupo vacío no lleva cabecera, y sin clientes no hay nada', () => {
    expect(shape(groupClients(CLIENTS, []))).toEqual(['onTrack:4', 'a', 'b', 'c', 'd']);
    expect(shape(groupClients([client('a')], [row('a', 'x')]))).toEqual(['attention:1', 'a']);
    expect(groupClients([], [row('a', 'x')])).toEqual([]);
  });

  it('sin saber cómo van no hay grupos', () => {
    expect(shape(groupClients(CLIENTS, null))).toEqual(['a', 'b', 'c', 'd']);
  });

  it('quien no tiene fila en el Panel va con el resto, sin estado', () => {
    const items = groupClients(CLIENTS.slice(0, 2), [row('a')]);
    expect(items.map((item) => item.kind === 'client' && item.status)).toEqual([
      false,
      row('a'),
      null,
    ]);
  });
});
