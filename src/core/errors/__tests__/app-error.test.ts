import { AppError, isAppError } from '../app-error';

describe('AppError', () => {
  it('lleva el código y deduce del catálogo el tipo y si se puede reintentar', () => {
    const network = new AppError('network');
    expect(network.code).toBe('network');
    expect(network.kind).toBe('network');
    expect(network.retryable).toBe(true);

    const forbidden = new AppError('forbidden');
    expect(forbidden.kind).toBe('forbidden');
    expect(forbidden.retryable).toBe(false);

    expect(new AppError('invitation_expired').kind).toBe('conflict');
  });

  it('el mensaje es el código y nada más: nunca un texto del servidor', () => {
    const error = new AppError('server');
    expect(error.message).toBe('server');
    expect(error.name).toBe('AppError');
    expect(error).toBeInstanceOf(Error);
  });

  it('da la clave de i18n del texto que se enseña', () => {
    expect(new AppError('plan_empty').userMessageKey).toBe('errors:plan_empty');
  });

  it('guarda la causa que se le da, y sin ella no hay causa', () => {
    const cause = { source: 'postgrest', code: '42501', status: 403 } as const;
    expect(new AppError('forbidden', cause).cause).toEqual(cause);
    expect(new AppError('forbidden').cause).toBeUndefined();
  });

  it('isAppError distingue un AppError de cualquier otro valor', () => {
    expect(isAppError(new AppError('unknown'))).toBe(true);
    expect(isAppError(new Error('unknown'))).toBe(false);
    expect(isAppError({ code: 'unknown' })).toBe(false);
    expect(isAppError(null)).toBe(false);
  });
});
