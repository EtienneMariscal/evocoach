import { useQuery, type QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError } from '@/core/errors';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';

import { useRefreshErrorToast } from '../use-refresh-error-toast';
import { useToastStore } from '../toast-store';

let client: QueryClient;
/** Lo que responde el «servidor»: una prueba lo cambia entre lecturas (las lecturas no se cuentan: el montaje puede repetirse). */
let server: () => Promise<string>;
let reads: number;

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryTestProvider client={client}>{children}</QueryTestProvider>
);

/** Una consulta cualquiera con el aviso de relectura fallida enganchado, como lo usan las secciones de la ficha. */
function useProbe() {
  const query = useQuery({
    queryKey: ['probe'],
    queryFn: () => {
      reads += 1;
      return server();
    },
  });
  useRefreshErrorToast(query);
  return query;
}

/** Monta la consulta y espera a que tenga su primer dato. */
async function mountWithData() {
  server = () => Promise.resolve('uno');
  const { result } = await renderHook(() => useProbe(), { wrapper });
  await waitFor(() => {
    expect(result.current.data).toBe('uno');
  });
  return result;
}

beforeEach(() => {
  client = createTestQueryClient();
  reads = 0;
  useToastStore.setState({ toast: null });
});

describe('useRefreshErrorToast', () => {
  it('no avisa mientras todo va bien', async () => {
    await mountWithData();

    expect(useToastStore.getState().toast).toBeNull();
  });

  it('no avisa si la PRIMERA lectura falla: ese fallo lo enseña la pantalla en su sitio', async () => {
    server = () => Promise.reject(new AppError('server'));

    const { result } = await renderHook(() => useProbe(), { wrapper });

    await waitFor(() => {
      expect(result.current.isError).toBe(true);
    });
    expect(result.current.data).toBeUndefined();
    expect(useToastStore.getState().toast).toBeNull();
  });

  it('avisa con el texto del código cuando una relectura falla teniendo ya datos', async () => {
    const result = await mountWithData();
    server = () => Promise.reject(new AppError('server'));

    await act(async () => {
      await result.current.refetch();
    });

    await waitFor(() => {
      expect(useToastStore.getState().toast).not.toBeNull();
    });
    expect(useToastStore.getState().toast?.messageKey).toBe(new AppError('server').userMessageKey);
    // Los datos viejos se quedan: el aviso no los borra.
    expect(result.current.data).toBe('uno');
  });

  it('«Reintentar» del aviso vuelve a leer, y a la vista queda el dato nuevo', async () => {
    const result = await mountWithData();
    server = () => Promise.reject(new AppError('server'));
    await act(async () => {
      await result.current.refetch();
    });
    await waitFor(() => {
      expect(useToastStore.getState().toast?.onRetry).toBeDefined();
    });
    const readsBefore = reads;
    server = () => Promise.resolve('dos');

    await act(async () => {
      useToastStore.getState().toast?.onRetry?.();
    });

    await waitFor(() => {
      expect(result.current.data).toBe('dos');
    });
    expect(reads).toBeGreaterThan(readsBefore);
  });

  it('un fallo que no sale bien al repetir avisa sin «Reintentar»', async () => {
    const result = await mountWithData();
    server = () => Promise.reject(new AppError('forbidden'));

    await act(async () => {
      await result.current.refetch();
    });

    await waitFor(() => {
      expect(useToastStore.getState().toast).not.toBeNull();
    });
    expect(useToastStore.getState().toast?.onRetry).toBeUndefined();
  });
});
