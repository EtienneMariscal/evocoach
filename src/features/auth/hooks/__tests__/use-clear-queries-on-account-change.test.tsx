import { useQuery, type QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';

import { LOADING_SESSION } from '../../domain/session-state';
import { fakeAuthSession } from '../../testing/fake-auth-client';
import { useClearQueriesOnAccountChange } from '../use-clear-queries-on-account-change';
import { useSessionUser } from '../use-session';
import { useSessionStore } from '../session-store';

let queryClient: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryTestProvider client={queryClient}>{children}</QueryTestProvider>;
}

const KEY_A = ['onboarding', 'u-a', 'estado'] as const;
const KEY_B = ['onboarding', 'u-b', 'estado'] as const;

async function signIn(id: string) {
  await act(async () => {
    useSessionStore.getState().applySession(fakeAuthSession(id));
  });
}

async function signOut() {
  await act(async () => {
    useSessionStore.getState().applySession(null);
  });
}

function mountHook() {
  return renderHook(
    () => {
      useClearQueriesOnAccountChange();
    },
    { wrapper },
  );
}

beforeEach(() => {
  queryClient = createTestQueryClient();
  useSessionStore.setState(LOADING_SESSION);
});

describe('useClearQueriesOnAccountChange', () => {
  it('al cerrar la sesión vacía la caché de la cuenta (criterio de aceptación de T2.12)', async () => {
    await signIn('u-a');
    await mountHook();
    queryClient.setQueryData(KEY_A, { completed: true });

    await signOut();

    expect(queryClient.getQueryData(KEY_A)).toBeUndefined();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  it('si se pasa directamente de una cuenta a otra, vacía lo de la primera', async () => {
    await signIn('u-a');
    await mountHook();
    queryClient.setQueryData(KEY_A, { completed: true });

    await signIn('u-b');

    expect(queryClient.getQueryData(KEY_A)).toBeUndefined();
  });

  it('al entrar desde «sin sesión» no toca la caché', async () => {
    await signOut();
    await mountHook();
    queryClient.setQueryData(KEY_B, { completed: false });

    await signIn('u-b');

    expect(queryClient.getQueryData(KEY_B)).toEqual({ completed: false });
  });

  it('al renovarse la sesión de la misma cuenta no toca la caché', async () => {
    await signIn('u-a');
    await mountHook();
    queryClient.setQueryData(KEY_A, { completed: true });

    await signIn('u-a');

    expect(queryClient.getQueryData(KEY_A)).toEqual({ completed: true });
  });

  it('al restaurar la sesión guardada (de «cargando» a una cuenta) no toca la caché', async () => {
    await mountHook();
    queryClient.setQueryData(KEY_A, { completed: true });

    await signIn('u-a');

    expect(queryClient.getQueryData(KEY_A)).toEqual({ completed: true });
  });

  it('al pasar de una cuenta a otra, lo que pide la cuenta nueva sí queda en la caché', async () => {
    await signIn('u-a');
    const { result } = await renderHook(
      () => {
        // Mismo orden que `AppNavigator`: primero el vaciado, después las consultas de la cuenta.
        useClearQueriesOnAccountChange();
        const id = useSessionUser()?.id ?? 'nadie';
        return useQuery({ queryKey: ['plans', id, 'activo'], queryFn: () => `datos de ${id}` });
      },
      { wrapper },
    );
    await waitFor(() => {
      expect(result.current.data).toBe('datos de u-a');
    });

    await signIn('u-b');

    await waitFor(() => {
      expect(result.current.data).toBe('datos de u-b');
    });
    expect(queryClient.getQueryData(['plans', 'u-a', 'activo'])).toBeUndefined();
    expect(queryClient.getQueryData(['plans', 'u-b', 'activo'])).toBe('datos de u-b');
  });

  it('también vacía las mutaciones del cliente de consultas', async () => {
    await signIn('u-a');
    await mountHook();
    await queryClient
      .getMutationCache()
      .build(queryClient, { mutationFn: () => Promise.resolve('hecho') })
      .execute(undefined);
    expect(queryClient.getMutationCache().getAll()).toHaveLength(1);

    await signOut();

    expect(queryClient.getMutationCache().getAll()).toHaveLength(0);
  });
});
