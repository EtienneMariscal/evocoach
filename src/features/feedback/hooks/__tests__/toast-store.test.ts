import { AppError } from '@/core/errors';

import { useToastStore } from '../toast-store';

const current = () => useToastStore.getState().toast;
const show = (error: unknown, options?: { onRetry?: () => void }) => {
  useToastStore.getState().show(error, options);
};

beforeEach(() => {
  useToastStore.setState({ toast: null });
});

describe('toast-store', () => {
  it('empieza sin ningún aviso', () => {
    expect(current()).toBeNull();
  });

  it('avisa con la clave del texto del código del error', () => {
    show(new AppError('network'));
    expect(current()?.messageKey).toBe('errors:network');
  });

  it('acepta un código de la app (el de un resultado «bien o fallo»)', () => {
    show('rate_limited');
    expect(current()?.messageKey).toBe('errors:rate_limited');
  });

  it('traduce lo que lanza Supabase, y no guarda su mensaje', () => {
    show({ code: 'PGRST003', message: 'Timed out acquiring connection for Marta Pérez' });
    expect(current()?.messageKey).toBe('errors:server');
    expect(JSON.stringify(current())).not.toContain('Marta');
  });

  it('un error desconocido es el aviso genérico', () => {
    show(new Error('detalle interno'));
    expect(current()?.messageKey).toBe('errors:unknown');
  });

  it('ofrece reintentar solo si repetir puede salir bien y alguien lo pide', () => {
    const onRetry = jest.fn();

    show(new AppError('network'), { onRetry });
    expect(current()?.onRetry).toBe(onRetry);

    show(new AppError('network'));
    expect(current()?.onRetry).toBeUndefined();

    show(new AppError('forbidden'), { onRetry });
    expect(current()?.onRetry).toBeUndefined();
  });

  it('un aviso nuevo sustituye al anterior y tiene otro id', () => {
    show(new AppError('network'));
    const first = current();

    show(new AppError('network'));

    expect(current()?.id).not.toBe(first?.id);
    expect(current()?.messageKey).toBe('errors:network');
  });

  it('dismiss sin id cierra el aviso', () => {
    show(new AppError('server'));
    useToastStore.getState().dismiss();
    expect(current()).toBeNull();
  });

  it('dismiss con el id de un aviso viejo no cierra el siguiente', () => {
    show(new AppError('server'));
    const oldId = current()?.id;
    show(new AppError('network'));

    useToastStore.getState().dismiss(oldId);

    expect(current()?.messageKey).toBe('errors:network');
  });

  it('dismissRetry cierra solo un aviso que ofrece «Reintentar»', () => {
    useToastStore.getState().show(new AppError('network'), { onRetry: jest.fn() });
    useToastStore.getState().dismissRetry();
    expect(current()).toBeNull();

    useToastStore.getState().show(new AppError('network'));
    const plain = current();
    useToastStore.getState().dismissRetry();
    expect(current()).toBe(plain);
    expect(plain).not.toBeNull();
  });

  it('dismiss con el id del aviso a la vista lo cierra', () => {
    show(new AppError('server'));
    useToastStore.getState().dismiss(current()?.id);
    expect(current()).toBeNull();
  });
});
