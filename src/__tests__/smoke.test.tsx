import { render, screen, waitFor } from '@testing-library/react-native';
import type * as ExpoRouter from 'expo-router';

import Index from '@/app/index';
import '@/core/i18n';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { ThemeProvider } from '@/ui/theme';

const mockRedirect = jest.fn();

jest.mock('expo-router', () => ({
  ...jest.requireActual<typeof ExpoRouter>('expo-router'),
  Redirect: ({ href }: { href: string }) => {
    mockRedirect(href);
    return null;
  },
}));
jest.mock('@/features/onboarding/data/onboarding-repository', () => ({
  onboardingRepository: {
    readState: jest.fn(),
    previewInvitation: jest.fn(),
    completeOnboarding: jest.fn(),
    recordConsent: jest.fn(),
  },
}));

const repo = jest.mocked(onboardingRepository);

const renderIndex = () =>
  render(
    <ThemeProvider>
      <QueryTestProvider client={createTestQueryClient()}>
        <Index />
      </QueryTestProvider>
    </ThemeProvider>,
  );

beforeEach(() => {
  mockRedirect.mockReset();
  repo.readState.mockReset();
  useSessionStore.setState(LOADING_SESSION);
});

describe('smoke', () => {
  it('resuelve el alias @/ y renderiza la pantalla provisional con sesión y el alta completa', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    repo.readState.mockResolvedValue({ completed: true, role: 'professional' });

    await renderIndex();

    expect(await screen.findByText('evocoach')).toBeTruthy();
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it('sin sesión manda a la pantalla de acceso', async () => {
    useSessionStore.getState().applySession(null);

    await renderIndex();

    expect(mockRedirect).toHaveBeenCalledWith('/login');
    expect(screen.queryByText('evocoach')).toBeNull();
  });

  it('con sesión pero sin el alta completa manda al alta', async () => {
    useSessionStore.getState().applySession(fakeAuthSession('u-1'));
    repo.readState.mockResolvedValue({ completed: false, role: null });

    await renderIndex();

    await waitFor(() => {
      expect(mockRedirect).toHaveBeenCalledWith('/role');
    });
    expect(screen.queryByText('evocoach')).toBeNull();
  });
});
