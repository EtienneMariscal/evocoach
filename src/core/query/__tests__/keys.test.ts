import { QueryClient } from '@tanstack/react-query';

import { userQueryKeys } from '../keys';

const plans = userQueryKeys('plans');

describe('userQueryKeys', () => {
  it('`all` es solo la feature', () => {
    expect(plans.all).toEqual(['plans']);
  });

  it('`user` añade la cuenta', () => {
    expect(plans.user('u-1')).toEqual(['plans', 'u-1']);
  });

  it('`scoped` añade el recurso y los parámetros, en ese orden', () => {
    expect(plans.scoped('u-1', 'active')).toEqual(['plans', 'u-1', 'active']);
    expect(plans.scoped('u-1', 'search', 'pan', { page: 2 })).toEqual([
      'plans',
      'u-1',
      'search',
      'pan',
      { page: 2 },
    ]);
  });

  it('cada nivel es prefijo del siguiente: se puede invalidar por feature, por cuenta o por consulta', () => {
    // Sin temporizador de limpieza: la prueba no deja nada pendiente.
    const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    client.setQueryData(plans.scoped('u-1', 'active'), 1);
    client.setQueryData(plans.scoped('u-1', 'list'), 2);
    client.setQueryData(plans.scoped('u-2', 'active'), 3);
    client.setQueryData(userQueryKeys('foods').scoped('u-1', 'search', 'pan'), 4);
    const find = (queryKey: readonly unknown[]) => client.getQueryCache().findAll({ queryKey });

    expect(find(plans.all)).toHaveLength(3);
    expect(find(plans.user('u-1'))).toHaveLength(2);
    expect(find(plans.scoped('u-1', 'active'))).toHaveLength(1);
    expect(find(userQueryKeys('foods').all)).toHaveLength(1);
  });

  it('dos cuentas nunca comparten consulta aunque pidan lo mismo', () => {
    expect(plans.scoped('u-1', 'active')).not.toEqual(plans.scoped('u-2', 'active'));
  });
});
