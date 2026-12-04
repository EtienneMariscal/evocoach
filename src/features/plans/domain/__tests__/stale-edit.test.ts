import { AppError } from '@/core/errors';

import { isStaleEdit } from '../stale-edit';

describe('isStaleEdit (T4.14)', () => {
  it('reconoce el conflicto: la fila cambió desde que se leyó', () => {
    expect(isStaleEdit(new AppError('conflict'))).toBe(true);
  });

  it.each(['not_found', 'network', 'forbidden', 'validation', 'server', 'unknown'] as const)(
    'un %s no es una edición pasada: la pantalla conserva el formulario',
    (code) => {
      expect(isStaleEdit(new AppError(code))).toBe(false);
    },
  );

  it('solo mira los AppError: un error cualquiera, un texto o null no cuentan', () => {
    expect(isStaleEdit(new Error('conflict'))).toBe(false);
    expect(isStaleEdit({ code: 'conflict' })).toBe(false);
    expect(isStaleEdit('conflict')).toBe(false);
    expect(isStaleEdit(null)).toBe(false);
    expect(isStaleEdit(undefined)).toBe(false);
  });
});
