import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
// Se cargan aquí las pantallas con `react-native-svg` y la cámara: con la caché de Jest fría, transformarlas dentro de la primera prueba pasaría
// de los 5 s de una prueba (como en `weight.test.tsx`).
import '@/features/tracking';
import '@/features/photos';
import { AppError } from '@/core/errors';
import privacyTexts from '@/core/i18n/locales/es/privacy.json';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { linksRepository } from '@/features/links/data/links-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { consentsRepository } from '@/features/privacy/data/consents-repository';
import type { ConsentRecord } from '@/features/privacy/domain/consent-status';
import { todayRepository } from '@/features/today/data/today-repository';
import { bodyMeasurementsRepository } from '@/features/tracking/data/body-measurements-repository';
import { routineRepository } from '@/features/workouts/data/routine-repository';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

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
jest.mock('@/features/photos/data/photo-consent-repository', () => ({
  photoConsentRepository: { isGranted: jest.fn(() => Promise.resolve(true)), grant: jest.fn() },
}));
jest.mock('@/features/tracking/data/body-measurements-repository', () => ({
  WEIGHT_HISTORY_LIMIT: 400,
  bodyMeasurementsRepository: {
    weightHistory: jest.fn(),
    saveWeight: jest.fn(),
    measurementHistory: jest.fn(() => Promise.resolve([])),
  },
}));
jest.mock('@/features/privacy/data/consents-repository', () => ({
  consentsRepository: { current: jest.fn(), record: jest.fn() },
}));

const consents = jest.mocked(consentsRepository);
const AT = '2026-12-01T10:00:00Z';
const health = (granted: boolean): ConsentRecord => ({ purpose: 'health_data', granted, at: AT });

const ROUTES = [
  '/client/invitation-code',
  '/client/weight/new',
  '/client/measurements/new',
  '/client/photos/new',
] as const;

async function open(route: (typeof ROUTES)[number]) {
  useSessionStore.getState().applySession(fakeAuthSession('u-1'));
  await renderApp('/client');
  await waitFor(() => {
    expect(screen).toHavePathname('/client');
  });
  await testRouter.navigate(route);
  await waitFor(() => {
    expect(screen).toHavePathname(route);
  });
}

beforeEach(() => {
  mockNativeSettings();
  jest
    .mocked(onboardingRepository)
    .readState.mockResolvedValue({ completed: true, role: 'client' });
  jest.mocked(linksRepository).myProfessional.mockResolvedValue(null);
  jest.mocked(todayRepository).activeDiet.mockResolvedValue(null);
  jest.mocked(routineRepository).activeRoutine.mockResolvedValue(null);
  jest.mocked(bodyMeasurementsRepository).weightHistory.mockResolvedValue([]);
  consents.current.mockReset().mockResolvedValue([health(true)]);
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('sin el permiso de los datos de salud (T9.2)', () => {
  it.each(ROUTES)(
    '%s no deja rellenar nada: dice por qué y lleva a los permisos',
    async (route) => {
      consents.current.mockResolvedValue([health(false)]);
      await open(route);

      expect(await screen.findByTestId('health-consent-withdrawn')).toBeOnTheScreen();
      expect(screen.getByText(privacyTexts.withdrawn.body)).toBeOnTheScreen();
      expect(screen.queryByRole('button', { name: 'Guardar' })).toBeNull();
      expect(screen.queryByLabelText('Código de invitación')).toBeNull();

      await fireEvent.press(screen.getByRole('button', { name: privacyTexts.withdrawn.action }));
      await waitFor(() => {
        expect(screen).toHavePathname('/client/privacy');
      });
    },
  );

  it.each([
    ['con el permiso dado', () => Promise.resolve([health(true)])],
    ['sin ninguna respuesta guardada', () => Promise.resolve([])],
    [
      'con otro permiso retirado',
      () =>
        Promise.resolve([
          health(true),
          { purpose: 'progress_photos' as const, granted: false, at: AT },
        ]),
    ],
    ['si no se puede saber (sin red)', () => Promise.reject(new AppError('network'))],
    ['mientras se lee', () => new Promise<never>(() => undefined)],
  ])('%s, la pantalla sale como siempre', async (_name, read) => {
    consents.current.mockImplementation(read);
    await open('/client/invitation-code');

    expect(await screen.findByLabelText('Código de invitación')).toBeOnTheScreen();
    expect(screen.queryByTestId('health-consent-withdrawn')).toBeNull();
  });

  it('lo escrito no se pierde cuando llega la respuesta', async () => {
    let answer: (records: readonly ConsentRecord[]) => void = () => undefined;
    consents.current.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    await open('/client/invitation-code');
    await fireEvent.changeText(await screen.findByLabelText('Código de invitación'), '7K3M9Q2X');

    answer([health(true)]);
    await waitFor(() => {
      expect(consents.current).toHaveBeenCalled();
    });

    expect(screen.getByLabelText('Código de invitación')).toHaveDisplayValue('7K3M9Q2X');
  });
});
