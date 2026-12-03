import { filterClients, searchKey, sortClients, type ClientSummary } from '../client-list';

function client(overrides: Partial<ClientSummary> & { linkId: string }): ClientSummary {
  return {
    clientId: `client-${overrides.linkId}`,
    fullName: 'Ana Pérez',
    startedAt: '2026-12-01T10:00:00Z',
    ...overrides,
  };
}

describe('searchKey', () => {
  it('quita tildes y mayúsculas', () => {
    expect(searchKey('María PÉREZ Núñez')).toBe('maria perez nunez');
  });

  it('colapsa los espacios y recorta los extremos', () => {
    expect(searchKey('  Ana \t  Pérez \n')).toBe('ana perez');
  });

  it('un texto vacío es vacío', () => {
    expect(searchKey('')).toBe('');
    expect(searchKey('   ')).toBe('');
  });
});

describe('filterClients', () => {
  const maria = client({ linkId: '1', fullName: 'María Pérez' });
  const jose = client({ linkId: '2', fullName: 'José Martínez' });
  const sinNombre = client({ linkId: '3', fullName: null });
  const all = [maria, jose, sinNombre];

  it('sin búsqueda devuelve todos, también los que no tienen nombre', () => {
    expect(filterClients(all, '')).toEqual(all);
    expect(filterClients(all, '   ')).toEqual(all);
  });

  it('encuentra sin distinguir tildes ni mayúsculas', () => {
    expect(filterClients(all, 'maria')).toEqual([maria]);
    expect(filterClients(all, 'JOSE')).toEqual([jose]);
    expect(filterClients(all, 'martinez')).toEqual([jose]);
  });

  it('busca por parte del nombre', () => {
    expect(filterClients(all, 'ere')).toEqual([maria]);
  });

  it('exige todas las palabras, en cualquier orden', () => {
    expect(filterClients(all, 'perez maria')).toEqual([maria]);
    expect(filterClients(all, 'maria martinez')).toEqual([]);
  });

  it('con búsqueda no devuelve a los que no tienen nombre', () => {
    expect(filterClients(all, 'a')).not.toContain(sinNombre);
  });

  it('sin coincidencias devuelve una lista vacía', () => {
    expect(filterClients(all, 'zzz')).toEqual([]);
  });
});

describe('sortClients', () => {
  it('ordena por nombre sin distinguir tildes ni mayúsculas', () => {
    const sorted = sortClients([
      client({ linkId: '1', fullName: 'Óscar Gil' }),
      client({ linkId: '2', fullName: 'ana Ruiz' }),
      client({ linkId: '3', fullName: 'Beatriz Sanz' }),
      client({ linkId: '4', fullName: 'Álvaro Mora' }),
    ]);

    expect(sorted.map((c) => c.fullName)).toEqual([
      'Álvaro Mora',
      'ana Ruiz',
      'Beatriz Sanz',
      'Óscar Gil',
    ]);
  });

  it('los que no tienen nombre van al final', () => {
    const sorted = sortClients([
      client({ linkId: '1', fullName: null }),
      client({ linkId: '2', fullName: 'Zoe Vega' }),
      client({ linkId: '3', fullName: 'Ana Ruiz' }),
    ]);

    expect(sorted.map((c) => c.linkId)).toEqual(['3', '2', '1']);
  });

  it('con el mismo nombre, el vínculo más antiguo primero', () => {
    const sorted = sortClients([
      client({ linkId: 'nuevo', fullName: 'Ana Ruiz', startedAt: '2026-12-02T00:00:00Z' }),
      client({ linkId: 'antiguo', fullName: 'ana ruiz', startedAt: '2026-11-01T00:00:00Z' }),
    ]);

    expect(sorted.map((c) => c.linkId)).toEqual(['antiguo', 'nuevo']);
  });

  it('no modifica la lista de entrada', () => {
    const input = [
      client({ linkId: '1', fullName: 'Zoe Vega' }),
      client({ linkId: '2', fullName: 'Ana Ruiz' }),
    ];

    sortClients(input);

    expect(input.map((c) => c.linkId)).toEqual(['1', '2']);
  });
});
