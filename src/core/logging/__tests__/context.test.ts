import {
  addLogContextListener,
  getLogContext,
  resetLogContext,
  setLogContext,
  type LogContext,
} from '../context';

beforeEach(() => {
  resetLogContext();
});

describe('contexto de los registros', () => {
  it('empieza sin rol', () => {
    expect(getLogContext()).toEqual({ role: null });
  });

  it('fija el rol y lo avisa a los destinos', () => {
    const received: LogContext[] = [];
    addLogContextListener((context) => received.push(context));

    setLogContext({ role: 'professional' });

    expect(getLogContext().role).toBe('professional');
    expect(received).toEqual([{ role: 'professional' }]);
  });

  it('quita el rol con null', () => {
    setLogContext({ role: 'client' });
    const received: LogContext[] = [];
    addLogContextListener((context) => received.push(context));

    setLogContext({ role: null });

    expect(getLogContext().role).toBeNull();
    expect(received).toEqual([{ role: null }]);
  });

  it('sin cambios no avisa: ni repitiendo el valor ni sin indicar el rol', () => {
    setLogContext({ role: 'client' });
    const listener = jest.fn();
    addLogContextListener(listener);

    setLogContext({ role: 'client' });
    setLogContext({});

    expect(listener).not.toHaveBeenCalled();
    expect(getLogContext().role).toBe('client');
  });

  it('un destino que falla no impide avisar a los demás ni lanza', () => {
    addLogContextListener(() => {
      throw new Error('destino roto');
    });
    const healthy = jest.fn();
    addLogContextListener(healthy);

    expect(() => {
      setLogContext({ role: 'professional' });
    }).not.toThrow();

    expect(healthy).toHaveBeenCalledTimes(1);
  });

  it('quitar un destino deja de avisarle', () => {
    const listener = jest.fn();
    const remove = addLogContextListener(listener);
    remove();

    setLogContext({ role: 'client' });

    expect(listener).not.toHaveBeenCalled();
  });
});
