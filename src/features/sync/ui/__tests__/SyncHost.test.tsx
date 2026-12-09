import { render, screen } from '@testing-library/react-native';

import { startAppSyncSession } from '@/core/offline/runtime';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { SyncHost } from '../SyncHost';
import { SyncHost as SyncHostFromIndex } from '../../index';

const start = jest.mocked(startAppSyncSession);

beforeEach(() => {
  start.mockReset();
  start.mockReturnValue(new Promise(() => undefined));
  useSessionStore.setState(LOADING_SESSION);
});

describe('SyncHost', () => {
  it('no pinta nada y arranca la sincronización de la cuenta con sesión', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('cli-1'));

    const { toJSON } = await render(
      <QueryTestProvider client={createTestQueryClient()}>
        <SyncHost />
      </QueryTestProvider>,
    );

    expect(toJSON()).toBeNull();
    expect(screen.toJSON()).toBeNull();
    expect(start).toHaveBeenCalledWith('cli-1');
  });

  it('el índice de la feature lo exporta', () => {
    expect(SyncHostFromIndex).toBe(SyncHost);
  });
});
