import type { QueryClient } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { clientsRepository } from '../../data/clients-repository';
import type { ClientSummary } from '../../domain/client-list';
import { clientKey, clientsListKey, useClient } from '../use-clients';

jest.mock('../../data/clients-repository', () => ({
  clientsRepository: { list: jest.fn(), get: jest.fn() },
}));

const repo = jest.mocked(clientsRepository);
let client: QueryClient;

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryTestProvider client={client}>{children}</QueryTestProvider>
);

const summary = (clientId: string, fullName: string): ClientSummary => ({
  linkId: `link-${clientId}`,
  clientId,
  fullName,
  startedAt: '2026-12-01T10:00:00Z',
});

beforeEach(() => {
  client = createTestQueryClient();
  repo.get.mockReset();
  useSessionStore.setState(LOADING_SESSION);
});

describe('clientKey', () => {
  it('lleva la cuenta del profesional y el cliente: ni dos clientes ni dos cuentas comparten caché', () => {
    expect(clientKey('pro-1', 'cli-1')).toEqual(['clients', 'pro-1', 'detail', 'cli-1']);
    expect(clientKey('pro-1', 'cli-1')).not.toEqual(clientKey('pro-1', 'cli-2'));
    expect(clientKey('pro-1', 'cli-1')).not.toEqual(clientKey('pro-2', 'cli-1'));
  });

  it('cuelga de la misma familia que la lista, para que una invalidación de la cuenta la alcance', () => {
    expect(clientKey('pro-1', 'cli-1').slice(0, 2)).toEqual(clientsListKey('pro-1').slice(0, 2));
  });
});

describe('useClient', () => {
  it('sin sesión no consulta nada', async () => {
    useSessionStore.getState().applySession(null);

    const { result } = await renderHook(() => useClient('cli-1'), { wrapper });

    expect(result.current.data).toBeUndefined();
    expect(repo.get).not.toHaveBeenCalled();
  });

  it('lee cada cliente por su id y no mezcla las respuestas de dos clientes', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
    repo.get.mockImplementation((id: string) =>
      Promise.resolve(summary(id, id === 'cli-1' ? 'Ana' : 'Beto')),
    );
    const { result, rerender } = await renderHook((props: { id: string }) => useClient(props.id), {
      wrapper,
      initialProps: { id: 'cli-1' },
    });
    await waitFor(() => {
      expect(result.current.data?.fullName).toBe('Ana');
    });

    await rerender({ id: 'cli-2' });

    await waitFor(() => {
      expect(result.current.data?.fullName).toBe('Beto');
    });
    expect(repo.get).toHaveBeenCalledTimes(2);
    expect(client.getQueryData(clientKey('pro-1', 'cli-1'))).toMatchObject({ fullName: 'Ana' });
    expect(client.getQueryData(clientKey('pro-1', 'cli-2'))).toMatchObject({ fullName: 'Beto' });
  });
});
