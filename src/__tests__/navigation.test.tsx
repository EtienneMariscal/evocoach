import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
import { authRepository } from '@/features/auth/data/auth-repository';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { AppError } from '@/core/errors';
import { useOnboardingDraft } from '@/features/onboarding/hooks/onboarding-draft-store';
import { clientCheckinRepository } from '@/features/checkins/data/client-checkin-repository';
import { clientsRepository } from '@/features/clients/data/clients-repository';
import { foodsRepository } from '@/features/library/data/foods-repository';
import { onboardingStateKey } from '@/features/onboarding/hooks/use-onboarding-state';
import { mealCompletionsRepository } from '@/features/today/data/meal-completions-repository';
import { todayRepository } from '@/features/today/data/today-repository';
import { bodyMeasurementsRepository } from '@/features/tracking/data/body-measurements-repository';
import { routineRepository } from '@/features/workouts/data/routine-repository';
import { workoutSessionsRepository } from '@/features/workouts/data/workout-sessions-repository';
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
jest.mock('@/features/clients/data/clients-repository', () => ({
  CLIENT_LIST_LIMIT: 500,
  clientsRepository: { list: jest.fn() },
}));
jest.mock('@/features/library/data/foods-repository', () => ({
  foodsRepository: { search: jest.fn() },
}));
jest.mock('@/features/auth/data/auth-repository', () => ({
  authRepository: { signOut: jest.fn() },
}));

jest.mock('@/features/today/data/today-repository', () => ({
  todayRepository: { activeDiet: jest.fn() },
}));
// «Progreso» (T5.6) lee el historial de peso al abrirse.
jest.mock('@/features/tracking/data/body-measurements-repository', () => ({
  WEIGHT_HISTORY_LIMIT: 400,
  bodyMeasurementsRepository: { weightHistory: jest.fn(), saveWeight: jest.fn() },
}));
jest.mock('@/features/workouts/data/routine-repository', () => ({
  routineRepository: { activeRoutine: jest.fn() },
}));
// «Plan» (T5.9) lee lo marcado y los entrenos terminados de la semana al abrirse.
jest.mock('@/features/today/data/meal-completions-repository', () => ({
  mealCompletionsRepository: { forPeriod: jest.fn() },
}));
jest.mock('@/features/workouts/data/workout-sessions-repository', () => ({
  workoutSessionsRepository: { completedDays: jest.fn() },
}));

// «Check-in» (T7.9) lee el check-in pendiente al abrirse.
jest.mock('@/features/checkins/data/client-checkin-repository', () => ({
  clientCheckinRepository: { pending: jest.fn(), submit: jest.fn() },
}));

const onboarding = jest.mocked(onboardingRepository);
const checkins = jest.mocked(clientCheckinRepository);
const today = jest.mocked(todayRepository);
const measurements = jest.mocked(bodyMeasurementsRepository);
const routine = jest.mocked(routineRepository);
const completions = jest.mocked(mealCompletionsRepository);
const sessions = jest.mocked(workoutSessionsRepository);
const auth = jest.mocked(authRepository);
const clients = jest.mocked(clientsRepository);
const foods = jest.mocked(foodsRepository);

const PROFESSIONAL_AREA = ['/professional', '/professional/clients', '/professional/library'];
const CLIENT_AREA = ['/client', '/client/plan', '/client/progress', '/client/check-in'];
const ONBOARDING_AREA = ['/role', '/invite-code'];
const AUTH_AREA = ['/login', '/register'];

type Who = 'signed-out' | 'needs-onboarding' | 'professional' | 'client';

/** Deja la app como la vería cada tipo de persona al abrirla. */
function setUp(who: Who) {
  if (who === 'signed-out') {
    useSessionStore.getState().applySession(null);
    return;
  }
  useSessionStore.getState().applySession(fakeAuthSession('u-1'));
  onboarding.readState.mockResolvedValue(
    who === 'needs-onboarding' ? { completed: false, role: null } : { completed: true, role: who },
  );
}

beforeEach(() => {
  mockNativeSettings();
  today.activeDiet.mockReset().mockResolvedValue(null);
  measurements.weightHistory.mockReset().mockResolvedValue([]);
  routine.activeRoutine.mockReset().mockResolvedValue(null);
  completions.forPeriod.mockReset().mockResolvedValue([]);
  sessions.completedDays.mockReset().mockResolvedValue([]);
  checkins.pending.mockReset().mockResolvedValue(null);
  onboarding.readState.mockReset();
  auth.signOut.mockReset().mockResolvedValue({ ok: true });
  clients.list.mockReset().mockResolvedValue([]);
  foods.search.mockReset().mockResolvedValue([]);
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useOnboardingDraft.getState().reset();
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('navegación por rol', () => {
  describe('cada persona llega a su zona desde la raíz', () => {
    it.each<[Who, string]>([
      ['signed-out', '/login'],
      ['needs-onboarding', '/role'],
      ['professional', '/professional'],
      ['client', '/client'],
    ])('«%s» acaba en %s', async (who, home) => {
      setUp(who);

      await renderApp('/');

      await waitFor(() => {
        expect(screen).toHavePathname(home);
      });
    });
  });

  describe('un CLIENTE no puede abrir rutas del profesional (criterio de aceptación de T2.8)', () => {
    it.each(PROFESSIONAL_AREA)('por enlace a %s acaba en su inicio', async (url) => {
      setUp('client');

      await renderApp(url);

      await waitFor(() => {
        expect(screen).toHavePathname('/client');
      });
      expect(screen.queryByTestId('dashboard-list')).toBeNull();
    });

    it('navegando desde la app a una ruta del profesional se queda donde estaba', async () => {
      setUp('client');
      await renderApp('/client');
      await waitFor(() => {
        expect(screen).toHavePathname('/client');
      });

      await act(async () => {
        router.navigate('/professional/clients');
      });

      await waitFor(() => {
        expect(screen).toHavePathname('/client');
      });
      expect(
        screen.queryByText('Aquí verás a tus clientes y podrás invitar a otros nuevos.'),
      ).toBeNull();
    });
  });

  describe('un PROFESIONAL no puede abrir rutas del cliente', () => {
    it.each(CLIENT_AREA)('por enlace a %s acaba en su inicio', async (url) => {
      setUp('professional');

      await renderApp(url);

      await waitFor(() => {
        expect(screen).toHavePathname('/professional');
      });
      expect(screen.queryByText('Aquí verás tus comidas y tu entreno de hoy.')).toBeNull();
    });

    it('navegando desde la app a una ruta del cliente se queda donde estaba', async () => {
      setUp('professional');
      await renderApp('/professional');
      await waitFor(() => {
        expect(screen).toHavePathname('/professional');
      });

      await act(async () => {
        router.navigate('/client/plan');
      });

      await waitFor(() => {
        expect(screen).toHavePathname('/professional');
      });
    });
  });

  describe('quien no tiene sesión no ve ninguna zona con datos', () => {
    it.each([...PROFESSIONAL_AREA, ...CLIENT_AREA, ...ONBOARDING_AREA])(
      'por enlace a %s acaba en el acceso',
      async (url) => {
        setUp('signed-out');

        await renderApp(url);

        await waitFor(() => {
          expect(screen).toHavePathname('/login');
        });
      },
    );
  });

  describe('quien no ha completado el alta solo ve el alta', () => {
    it.each([...PROFESSIONAL_AREA, ...CLIENT_AREA, ...AUTH_AREA])(
      'por enlace a %s acaba en la elección del rol',
      async (url) => {
        setUp('needs-onboarding');

        await renderApp(url);

        await waitFor(() => {
          expect(screen).toHavePathname('/role');
        });
      },
    );

    it('puede avanzar por las pantallas del alta', async () => {
      setUp('needs-onboarding');
      // La pantalla del código solo se abre habiendo elegido el rol de cliente (si no, vuelve a la elección).
      useOnboardingDraft.getState().chooseRole('client');
      await renderApp('/role');
      await waitFor(() => {
        expect(screen).toHavePathname('/role');
      });

      await act(async () => {
        router.push('/invite-code');
      });

      await waitFor(() => {
        expect(screen).toHavePathname('/invite-code');
      });
    });
  });

  describe('con el alta completa no se vuelve al acceso ni al alta', () => {
    const ENTRY_URLS = [...AUTH_AREA, ...ONBOARDING_AREA];

    describe.each<[Who, string]>([
      ['professional', '/professional'],
      ['client', '/client'],
    ])('«%s»', (who, home) => {
      it.each(ENTRY_URLS)(`por enlace a %s acaba en ${home}`, async (url) => {
        setUp(who);

        await renderApp(url);

        await waitFor(() => {
          expect(screen).toHavePathname(home);
        });
      });
    });
  });

  describe('dentro de su zona se mueve por las pestañas', () => {
    it('el profesional ve sus cuatro pestañas y llega a cada pantalla', async () => {
      setUp('professional');
      await renderApp('/professional');

      for (const [tab, url] of [
        ['Panel', '/professional'],
        ['Clientes', '/professional/clients'],
        ['Biblioteca', '/professional/library'],
        ['Ajustes', '/professional/settings'],
      ] as const) {
        await fireEvent.press(await screen.findByRole('button', { name: new RegExp(tab) }));
        await waitFor(() => {
          expect(screen).toHavePathname(url);
        });
      }
    });

    it('el cliente ve sus cinco pestañas y llega a cada pantalla', async () => {
      setUp('client');
      await renderApp('/client');

      for (const [tab, url] of [
        ['Hoy', '/client'],
        ['Plan', '/client/plan'],
        ['Progreso', '/client/progress'],
        ['Check-in', '/client/check-in'],
        ['Ajustes', '/client/settings'],
      ] as const) {
        await fireEvent.press(await screen.findByRole('button', { name: new RegExp(tab) }));
        await waitFor(() => {
          expect(screen).toHavePathname(url);
        });
      }
    });

    it('la barra dice cuál es la pestaña activa y solo escribe el nombre de esa', async () => {
      setUp('client');
      await renderApp('/client');

      const today = await screen.findByTestId('tab-today');
      const plan = screen.getByTestId('tab-plan');
      expect(today).toBeSelected();
      expect(plan).not.toBeSelected();
      expect(within(today).getByText('Hoy').props).toMatchObject({ maxFontSizeMultiplier: 1.3 });
      expect(within(plan).queryByText('Plan')).toBeNull();

      await fireEvent.press(plan);

      expect(await screen.findByTestId('tab-plan')).toBeSelected();
      expect(within(screen.getByTestId('tab-plan')).getByText('Plan')).toBeOnTheScreen();
      expect(within(screen.getByTestId('tab-today')).queryByText('Hoy')).toBeNull();
    });

    it('en ajustes se puede cerrar la sesión', async () => {
      setUp('client');
      await renderApp('/client');
      await waitFor(() => {
        expect(screen).toHavePathname('/client');
      });
      await testRouter.navigate('/client/settings');

      await fireEvent.press(await screen.findByRole('button', { name: 'Cerrar sesión' }));

      expect(auth.signOut).toHaveBeenCalledTimes(1);
    });

    it('si cerrar la sesión falla, lo avisa con el texto del error y deja reintentar', async () => {
      setUp('client');
      await renderApp('/client');
      await waitFor(() => {
        expect(screen).toHavePathname('/client');
      });
      await testRouter.navigate('/client/settings');
      auth.signOut.mockResolvedValueOnce({ ok: false, error: 'network' });

      await fireEvent.press(await screen.findByRole('button', { name: 'Cerrar sesión' }));

      expect(
        await screen.findByText('No hay conexión. Comprueba tu red e inténtalo de nuevo.'),
      ).toBeOnTheScreen();
      await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
      expect(auth.signOut).toHaveBeenCalledTimes(2);
      await waitFor(() => {
        expect(screen.queryByText(/No hay conexión/)).toBeNull();
      });
    });
  });

  describe('mientras no se sabe la zona', () => {
    it('al leer el perfil enseña la carga y no abre ninguna zona', async () => {
      useSessionStore.getState().applySession(fakeAuthSession('u-1'));
      onboarding.readState.mockReturnValue(new Promise(() => undefined));

      await renderApp('/client/plan');

      expect(await screen.findByText('Cargando tu cuenta…')).toBeTruthy();
      expect(screen).toHavePathname('/');
      expect(screen.queryByText('Todavía no tienes plan')).toBeNull();
    });

    it('si no puede leer el perfil enseña el fallo y deja reintentar', async () => {
      useSessionStore.getState().applySession(fakeAuthSession('u-1'));
      // Un fallo de red se reintenta dos veces con espera antes de rendirse; el resto, no.
      onboarding.readState.mockRejectedValueOnce(new AppError('forbidden'));

      await renderApp('/professional');

      expect(await screen.findByText('No se pudo cargar tu cuenta')).toBeTruthy();
      expect(screen.getByText('No tienes permiso para hacer esto.')).toBeTruthy();
      expect(screen).toHavePathname('/');

      onboarding.readState.mockResolvedValue({ completed: true, role: 'professional' });
      await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

      await waitFor(() => {
        expect(screen).toHavePathname('/professional');
      });
      expect(onboarding.readState).toHaveBeenCalledTimes(2);
    });

    it('si no puede leer el perfil deja cerrar la sesión', async () => {
      useSessionStore.getState().applySession(fakeAuthSession('u-1'));
      onboarding.readState.mockRejectedValue(new AppError('unknown'));

      await renderApp('/');
      await fireEvent.press(await screen.findByRole('button', { name: 'Cerrar sesión' }));

      expect(auth.signOut).toHaveBeenCalledTimes(1);
    });
  });

  describe('cuando cambia quién es la persona, la app la lleva sola a su zona', () => {
    it('al iniciar sesión pasa del acceso a su zona', async () => {
      setUp('signed-out');
      await renderApp('/login');
      await waitFor(() => {
        expect(screen).toHavePathname('/login');
      });

      onboarding.readState.mockResolvedValue({ completed: true, role: 'client' });
      await act(async () => {
        useSessionStore.getState().applySession(fakeAuthSession('u-1'));
      });

      await waitFor(() => {
        expect(screen).toHavePathname('/client');
      });
    });

    it('al cerrar la sesión pasa de su zona al acceso y vacía el borrador', async () => {
      setUp('professional');
      await renderApp('/professional');
      await waitFor(() => {
        expect(screen).toHavePathname('/professional');
      });
      await testRouter.navigate('/professional/clients');
      useOnboardingDraft.getState().chooseRole('client');

      await act(async () => {
        useSessionStore.getState().applySession(null);
      });

      await waitFor(() => {
        expect(screen).toHavePathname('/login');
      });
      expect(useOnboardingDraft.getState().role).toBeNull();
    });

    it('al completar el alta pasa a la zona del rol y vacía el borrador', async () => {
      setUp('needs-onboarding');
      const { queryClient } = await renderApp('/role');
      await waitFor(() => {
        expect(screen).toHavePathname('/role');
      });
      useOnboardingDraft.getState().chooseRole('professional');

      await act(async () => {
        queryClient.setQueryData(onboardingStateKey('u-1'), {
          completed: true,
          role: 'professional',
        });
      });

      await waitFor(() => {
        expect(screen).toHavePathname('/professional');
      });
      expect(useOnboardingDraft.getState().role).toBeNull();
    });
  });

  describe('recuperando la contraseña (la sesión ya está abierta)', () => {
    const RESET = '/reset-password?email=ana%40example.com';

    it('se queda en la pantalla de la contraseña nueva aunque ya haya sesión', async () => {
      setUp('professional');
      useRecoveryStore.setState({ pending: true });

      await renderApp(RESET);

      await waitFor(() => {
        expect(screen).toHavePathname('/reset-password');
      });
      expect(screen.queryByTestId('dashboard-list')).toBeNull();
    });

    it('al terminar pasa a la zona de su rol', async () => {
      setUp('professional');
      useRecoveryStore.setState({ pending: true });
      await renderApp(RESET);
      await waitFor(() => {
        expect(screen).toHavePathname('/reset-password');
      });

      await act(async () => {
        useRecoveryStore.getState().end();
      });

      await waitFor(() => {
        expect(screen).toHavePathname('/professional');
      });
    });
  });
});
