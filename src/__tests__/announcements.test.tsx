import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Linking } from 'react-native';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import type { Announcement } from '@/features/announcements/domain/announcement';
import { announcementsRepository } from '@/features/announcements/data/announcements-repository';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { linksRepository } from '@/features/links/data/links-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { todayRepository } from '@/features/today/data/today-repository';
import { routineRepository } from '@/features/workouts/data/routine-repository';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/announcements/data/announcements-repository', () => ({
  announcementsRepository: { unread: jest.fn(), markRead: jest.fn() },
}));
jest.mock('@/features/onboarding/data/onboarding-repository', () => ({
  onboardingRepository: {
    readState: jest.fn(),
    previewInvitation: jest.fn(),
    completeOnboarding: jest.fn(),
    recordConsent: jest.fn(),
  },
}));
jest.mock('@/features/links/data/links-repository', () => ({
  linksRepository: { myProfessional: jest.fn(), redeem: jest.fn(), endLink: jest.fn() },
}));
jest.mock('@/features/today/data/today-repository', () => ({
  todayRepository: { activeDiet: jest.fn() },
}));
jest.mock('@/features/workouts/data/routine-repository', () => ({
  routineRepository: { activeRoutine: jest.fn() },
}));

const repo = jest.mocked(announcementsRepository);

const TERMS: Announcement = {
  id: 'a-1',
  title: 'Cambian los términos de uso',
  body: 'Los nuevos valen desde el 1 de marzo.',
  link: 'terms',
};
const MAINTENANCE: Announcement = {
  id: 'a-2',
  title: 'El domingo no habrá servicio',
  body: 'De 8 a 9 de la mañana.',
  link: null,
};

type Role = 'client' | 'professional';
/** La base: lo que falta por leer. */
let unread: Announcement[];

async function openHome(role: Role) {
  useSessionStore.getState().applySession(fakeAuthSession('u-1'));
  jest.mocked(onboardingRepository).readState.mockResolvedValue({ completed: true, role });
  await renderApp(`/${role}`);
  await waitFor(() => {
    expect(repo.unread).toHaveBeenCalled();
  });
}
const heading = (notice: Announcement) => ({ name: notice.title });
const pressRead = (notice: Announcement) =>
  fireEvent.press(screen.getByRole('button', { name: `Entendido: ${notice.title}` }));

beforeEach(() => {
  mockNativeSettings();
  unread = [TERMS, MAINTENANCE];
  repo.unread.mockReset().mockImplementation(() => Promise.resolve(unread));
  repo.markRead.mockReset().mockImplementation((id) => {
    unread = unread.filter((notice) => notice.id !== id);
    return Promise.resolve();
  });
  jest.mocked(linksRepository).myProfessional.mockReset().mockResolvedValue(null);
  jest.mocked(todayRepository).activeDiet.mockReset().mockResolvedValue(null);
  jest.mocked(routineRepository).activeRoutine.mockReset().mockResolvedValue(null);
  useSessionStore.setState(LOADING_SESSION);
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('avisos para todas las cuentas (ADR 0115)', () => {
  it.each(['client', 'professional'] as const)(
    'salen en la primera pantalla hasta que se marcan como leídos (%s)',
    async (role) => {
      const openURL = jest.spyOn(Linking, 'openURL').mockReset().mockResolvedValue(undefined);
      await openHome(role);

      expect(await screen.findByRole('header', heading(TERMS))).toBeOnTheScreen();
      expect(screen.getByText(TERMS.body)).toBeOnTheScreen();
      expect(screen.getByRole('header', heading(MAINTENANCE))).toBeOnTheScreen();
      // Solo enlaza el que lleva una página.
      expect(screen.getAllByTestId(/^legal-/)).toHaveLength(1);
      await fireEvent.press(screen.getByRole('button', { name: 'Términos de uso' }));
      expect(openURL.mock.calls).toEqual([['https://www.evocoach.es/terminos']]);

      await pressRead(TERMS);

      await waitFor(() => {
        expect(screen.queryByRole('header', heading(TERMS))).toBeNull();
      });
      expect(repo.markRead.mock.calls).toEqual([[TERMS.id]]);
      expect(screen.getByRole('header', heading(MAINTENANCE))).toBeOnTheScreen();
    },
  );

  it('deja de verse aunque no se pueda volver a leer la lista', async () => {
    await openHome('client');
    await screen.findByRole('header', heading(TERMS));
    repo.unread.mockRejectedValue(new AppError('network'));

    await pressRead(TERMS);

    await waitFor(() => {
      expect(screen.queryByRole('header', heading(TERMS))).toBeNull();
    });
    expect(screen.getByRole('header', heading(MAINTENANCE))).toBeOnTheScreen();
  });

  it('si no se puede marcar, lo dice, sigue ahí y se puede repetir', async () => {
    unread = [TERMS];
    await openHome('client');
    await screen.findByRole('header', heading(TERMS));
    repo.markRead.mockRejectedValueOnce(new AppError('network'));

    await pressRead(TERMS);

    await waitFor(() => {
      expect(useToastStore.getState().toast).toMatchObject({ messageKey: 'errors:network' });
    });
    expect(screen.getByRole('header', heading(TERMS))).toBeOnTheScreen();
    await act(async () => {
      useToastStore.getState().toast?.onRetry?.();
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.queryByTestId('announcement')).toBeNull();
    });
  });

  it('con otra cuenta ya abierta no consta que lo haya leído ella', async () => {
    await openHome('client');
    await screen.findByRole('header', heading(TERMS));
    repo.markRead.mockRejectedValueOnce(new AppError('network'));
    await pressRead(TERMS);
    await waitFor(() => {
      expect(useToastStore.getState().toast).not.toBeNull();
    });
    const retry = useToastStore.getState().toast?.onRetry;

    await act(async () => {
      useSessionStore.getState().applySession(fakeAuthSession('u-2'));
      await Promise.resolve();
    });
    await act(async () => {
      retry?.();
      await Promise.resolve();
    });

    expect(repo.markRead).toHaveBeenCalledTimes(1);
  });

  it('si no se pueden leer, la pantalla sigue igual y no se avisa de nada', async () => {
    repo.unread.mockRejectedValue(new AppError('server'));
    await openHome('professional');

    expect(await screen.findByTestId('dashboard-list')).toBeOnTheScreen();
    expect(screen.queryByTestId('announcement')).toBeNull();
    expect(useToastStore.getState().toast).toBeNull();
  });
});
