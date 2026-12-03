/**
 * La lista de clientes del profesional (T3.4). TypeScript puro. Cada cliente es un vínculo ACTIVO: el profesional solo lee el
 * perfil de quien tiene vínculo activo (migración 003), así que un vínculo terminado no sale en la lista.
 */
export type ClientSummary = {
  /** El id del vínculo (el de `end_link`, T3.5). */
  readonly linkId: string;
  readonly clientId: string;
  /** El nombre del perfil; un perfil sin nombre se enseña con un texto de relleno. */
  readonly fullName: string | null;
  /** Instante ISO-8601 en UTC. */
  readonly startedAt: string;
};

/**
 * Lo que se compara al buscar: sin tildes ni mayúsculas y con los espacios colapsados, así «maria» encuentra «María Pérez» y
 * «  perez   maria » (el orden de las palabras da igual) también.
 */
export function searchKey(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Los clientes cuyo nombre contiene TODAS las palabras buscadas (en cualquier orden). Sin búsqueda, todos. */
export function filterClients(
  clients: readonly ClientSummary[],
  query: string,
): readonly ClientSummary[] {
  const words = searchKey(query).split(' ').filter(Boolean);
  if (words.length === 0) {
    return clients;
  }
  return clients.filter((client) => {
    const name = searchKey(client.fullName ?? '');
    return words.every((word) => name.includes(word));
  });
}

/** Por nombre, sin distinguir tildes ni mayúsculas; los que no tienen nombre, al final; a igualdad, el más antiguo primero. */
export function sortClients(clients: readonly ClientSummary[]): readonly ClientSummary[] {
  return [...clients].sort((a, b) => {
    if ((a.fullName === null) !== (b.fullName === null)) {
      return a.fullName === null ? 1 : -1;
    }
    const byName = searchKey(a.fullName ?? '').localeCompare(searchKey(b.fullName ?? ''), 'es');
    return byName !== 0 ? byName : a.startedAt.localeCompare(b.startedAt);
  });
}
