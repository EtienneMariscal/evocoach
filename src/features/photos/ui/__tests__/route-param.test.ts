import { routeParam } from '../route-param';

describe('routeParam', () => {
  it('un parámetro de ruta normal se queda como está', () => {
    expect(routeParam('cli-1')).toBe('cli-1');
  });

  it('si el parámetro se repite se toma el primero', () => {
    expect(routeParam(['cli-1', 'cli-2'])).toBe('cli-1');
  });

  it('sin parámetro, o con una lista vacía, es el texto vacío', () => {
    expect(routeParam(undefined)).toBe('');
    expect(routeParam([])).toBe('');
  });
});
