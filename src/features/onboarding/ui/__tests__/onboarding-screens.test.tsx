import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';

import '@/core/i18n';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { authRepository } from '@/features/auth/data/auth-repository';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { mockNativeSettings, renderThemed } from '@/ui/test-utils';

import { onboardingRepository } from '../../data/onboarding-repository';
import type { AppErrorCode } from '@/core/errors';
import type { OnboardingOutcome } from '../../domain/onboarding-outcome';
import type { ProfessionalPreview } from '../../domain/onboarding';
import { useOnboardingDraft } from '../../hooks/onboarding-draft-store';
import { usePendingInvitation } from '../../hooks/pending-invitation-store';
import { ClientProfileScreen } from '../ClientProfileScreen';
import { ConsentsScreen } from '../ConsentsScreen';
import { InviteCodeScreen } from '../InviteCodeScreen';
import { ProfessionalProfileScreen } from '../ProfessionalProfileScreen';
import { RoleScreen } from '../RoleScreen';

const mockRedirect = jest.fn();
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockBack = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: mockBack }),
  Redirect: ({ href }: { href: string }) => {
    mockRedirect(href);
    return null;
  },
}));
jest.mock('../../data/onboarding-repository', () => ({
  onboardingRepository: {
    readState: jest.fn(),
    previewInvitation: jest.fn(),
    completeOnboarding: jest.fn(),
    recordConsent: jest.fn(),
  },
}));
jest.mock('@/features/auth/data/auth-repository', () => ({
  authRepository: { signOut: jest.fn() },
}));

const repo = jest.mocked(onboardingRepository);
const auth = jest.mocked(authRepository);

const ANA: ProfessionalPreview = {
  fullName: 'Ana Pérez',
  businessName: 'Nutrición Ana',
  specialties: ['nutrition', 'training'],
};

const fail = (error: AppErrorCode): OnboardingOutcome<never> => ({ ok: false, error });

const renderScreen = (ui: React.ReactElement) =>
  renderThemed(<QueryTestProvider client={createTestQueryClient()}>{ui}</QueryTestProvider>);

const type = (label: string, value: string) =>
  fireEvent.changeText(screen.getByLabelText(label), value);
const press = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const toggle = (name: string) => fireEvent.press(screen.getByRole('checkbox', { name }));
const isChecked = (name: string) =>
  screen.getByRole('checkbox', { name }).props.accessibilityState.checked === true;

beforeEach(() => {
  mockNativeSettings();
  mockRedirect.mockReset();
  mockPush.mockReset();
  mockReplace.mockReset();
  mockBack.mockReset();
  useSessionStore.setState(LOADING_SESSION);
  useSessionStore.getState().applySession(fakeAuthSession('u-1'));
  useOnboardingDraft.getState().reset();
  usePendingInvitation.getState().clear();
  repo.previewInvitation.mockReset();
  repo.recordConsent.mockReset().mockResolvedValue({ ok: true });
  repo.completeOnboarding.mockReset().mockResolvedValue({ ok: true, role: 'client' });
  auth.signOut.mockReset().mockResolvedValue({ ok: true });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('RoleScreen', () => {
  it('ofrece los dos roles y avisa de que no se puede cambiar después', async () => {
    await renderScreen(<RoleScreen />);

    expect(screen.getByRole('header', { name: '¿Cómo vas a usar evocoach?' })).toBeTruthy();
    expect(screen.getByText('Esta elección no se puede cambiar después.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Soy profesional' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Soy cliente' })).toBeTruthy();
  });

  it('sin enlace de invitación no enseña el aviso de invitación pendiente', async () => {
    await renderScreen(<RoleScreen />);

    expect(screen.queryByText(/Has abierto una invitación/)).toBeNull();
  });

  it('con un enlace de invitación abierto avisa de que el código ya está guardado', async () => {
    usePendingInvitation.getState().save('ABCD2345');

    await renderScreen(<RoleScreen />);

    expect(
      screen.getByText(
        'Has abierto una invitación. Elige «Soy cliente» y tendrás su código ya escrito.',
      ),
    ).toBeTruthy();
    // El aviso no deja de ofrecer los dos roles: quien llegó por error de enlace puede ser profesional.
    expect(screen.getByRole('button', { name: 'Soy profesional' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Soy cliente' })).toBeTruthy();
  });

  it('la tarjeta lleva su explicación como pista para el lector de pantalla', async () => {
    await renderScreen(<RoleScreen />);

    expect(screen.getByRole('button', { name: 'Soy cliente' }).props.accessibilityHint).toBe(
      'Mi profesional me ha dado un código de invitación.',
    );
  });

  it('ser profesional guarda el rol y va a sus datos', async () => {
    await renderScreen(<RoleScreen />);

    await press('Soy profesional');

    expect(useOnboardingDraft.getState().role).toBe('professional');
    expect(mockPush).toHaveBeenCalledWith('/professional-profile');
  });

  it('ser cliente guarda el rol y va al código de invitación', async () => {
    await renderScreen(<RoleScreen />);

    await press('Soy cliente');

    expect(useOnboardingDraft.getState().role).toBe('client');
    expect(mockPush).toHaveBeenCalledWith('/invite-code');
  });

  it('es el primer paso: no ofrece volver, y sí cerrar la sesión', async () => {
    await renderScreen(<RoleScreen />);

    expect(screen.queryByRole('button', { name: 'Atrás' })).toBeNull();
    await act(async () => {
      await press('Cerrar sesión');
    });
    expect(auth.signOut).toHaveBeenCalledTimes(1);
  });
});

describe('ProfessionalProfileScreen', () => {
  beforeEach(() => {
    useOnboardingDraft.getState().chooseRole('professional');
  });

  it('sin el rol de profesional vuelve a la elección del rol', async () => {
    useOnboardingDraft.getState().reset();

    await renderScreen(<ProfessionalProfileScreen />);

    expect(mockRedirect).toHaveBeenCalledWith('/role');
  });

  it('enseña el nombre y las dos especialidades, sin nada marcado', async () => {
    await renderScreen(<ProfessionalProfileScreen />);

    expect(screen.getByLabelText('Nombre y apellidos')).toBeTruthy();
    expect(isChecked('Nutrición')).toBe(false);
    expect(isChecked('Entrenamiento')).toBe(false);
  });

  it('con el formulario vacío avisa y no avanza', async () => {
    await renderScreen(<ProfessionalProfileScreen />);

    await press('Continuar');

    expect(await screen.findByText('Escribe tu nombre.')).toBeTruthy();
    expect(screen.getByText('Elige al menos una especialidad.')).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('un nombre con caracteres invisibles se rechaza', async () => {
    await renderScreen(<ProfessionalProfileScreen />);
    await type('Nombre y apellidos', `Ana${String.fromCodePoint(0x200b)}Pérez`);
    await toggle('Nutrición');

    await press('Continuar');

    expect(
      await screen.findByText('El nombre tiene caracteres que no se pueden usar.'),
    ).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('guarda el nombre recortado y las especialidades, y sigue a los consentimientos', async () => {
    await renderScreen(<ProfessionalProfileScreen />);
    await type('Nombre y apellidos', '  Ana Pérez  ');
    await toggle('Nutrición');
    await toggle('Entrenamiento');
    expect(isChecked('Nutrición')).toBe(true);

    await press('Continuar');

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('/consents');
    });
    expect(useOnboardingDraft.getState()).toMatchObject({
      fullName: 'Ana Pérez',
      specialties: ['nutrition', 'training'],
    });
  });

  it('desmarcar una especialidad la quita', async () => {
    await renderScreen(<ProfessionalProfileScreen />);
    await type('Nombre y apellidos', 'Ana');
    await toggle('Nutrición');
    await toggle('Entrenamiento');
    await toggle('Nutrición');
    expect(isChecked('Nutrición')).toBe(false);

    await press('Continuar');

    await waitFor(() => {
      expect(useOnboardingDraft.getState().specialties).toEqual(['training']);
    });
  });

  it('al volver a la pantalla recupera lo que ya había escrito', async () => {
    useOnboardingDraft
      .getState()
      .saveProfessionalProfile({ fullName: 'Ana Pérez', specialties: ['training'] });

    await renderScreen(<ProfessionalProfileScreen />);

    expect(screen.getByLabelText('Nombre y apellidos').props.value).toBe('Ana Pérez');
    expect(isChecked('Entrenamiento')).toBe(true);
    expect(isChecked('Nutrición')).toBe(false);
  });

  it('permite volver atrás', async () => {
    await renderScreen(<ProfessionalProfileScreen />);

    await press('Atrás');

    expect(mockBack).toHaveBeenCalledTimes(1);
  });
});

describe('InviteCodeScreen', () => {
  beforeEach(() => {
    useOnboardingDraft.getState().chooseRole('client');
  });

  it('sin el rol de cliente vuelve a la elección del rol', async () => {
    useOnboardingDraft.getState().reset();

    await renderScreen(<InviteCodeScreen />);

    expect(mockRedirect).toHaveBeenCalledWith('/role');
  });

  it('un código con formato incorrecto avisa y no llama al servidor', async () => {
    await renderScreen(<InviteCodeScreen />);
    await type('Código de invitación', 'ABC');

    await press('Comprobar código');

    expect(await screen.findByText('El código tiene 8 letras y números.')).toBeTruthy();
    expect(repo.previewInvitation).not.toHaveBeenCalled();
  });

  it('comprueba el código NORMALIZADO y enseña quién invita', async () => {
    repo.previewInvitation.mockResolvedValue({ ok: true, professional: ANA });
    await renderScreen(<InviteCodeScreen />);
    await type('Código de invitación', ' abcd-2o45 ');

    await press('Comprobar código');

    expect(await screen.findByText('Ana Pérez')).toBeTruthy();
    expect(repo.previewInvitation).toHaveBeenCalledWith('ABCD2045');
    expect(screen.getByText('Negocio: Nutrición Ana')).toBeTruthy();
    expect(screen.getByText('Nutrición')).toBeTruthy();
    expect(screen.getByText('Entrenamiento')).toBeTruthy();
    // Todavía no se guarda: hasta confirmar, el código no está en el borrador.
    expect(useOnboardingDraft.getState().invitationCode).toBeNull();
  });

  it('repetir el envío desde el teclado mientras se comprueba no gasta otro intento', async () => {
    repo.previewInvitation.mockReturnValue(new Promise(() => undefined));
    await renderScreen(<InviteCodeScreen />);
    await type('Código de invitación', 'ABCD2345');

    await fireEvent(screen.getByLabelText('Código de invitación'), 'submitEditing');
    await fireEvent(screen.getByLabelText('Código de invitación'), 'submitEditing');

    expect(repo.previewInvitation).toHaveBeenCalledTimes(1);
  });

  it('sin nombre de negocio no enseña esa línea', async () => {
    repo.previewInvitation.mockResolvedValue({
      ok: true,
      professional: { ...ANA, businessName: null },
    });
    await renderScreen(<InviteCodeScreen />);
    await type('Código de invitación', 'ABCD2345');

    await press('Comprobar código');

    await screen.findByText('Ana Pérez');
    expect(screen.queryByText(/Negocio/)).toBeNull();
  });

  it('al confirmar guarda el código y quien invita, y sigue a los datos del cliente', async () => {
    repo.previewInvitation.mockResolvedValue({ ok: true, professional: ANA });
    await renderScreen(<InviteCodeScreen />);
    await type('Código de invitación', 'ABCD2345');
    await press('Comprobar código');
    await screen.findByText('Ana Pérez');

    await press('Sí, continuar');

    expect(useOnboardingDraft.getState()).toMatchObject({
      invitationCode: 'ABCD2345',
      professional: ANA,
    });
    expect(mockPush).toHaveBeenCalledWith('/client-profile');
  });

  describe('con el código de un enlace de invitación (T3.2)', () => {
    it('lo muestra ya escrito, sin comprobarlo hasta que la persona pulse', async () => {
      usePendingInvitation.getState().save('ABCD2345');

      await renderScreen(<InviteCodeScreen />);

      expect(screen.getByLabelText('Código de invitación').props.value).toBe('ABCD2345');
      expect(repo.previewInvitation).not.toHaveBeenCalled();
    });

    it('al comprobarlo bien lo da por usado: «Usar otro código» deja el campo vacío', async () => {
      repo.previewInvitation.mockResolvedValue({ ok: true, professional: ANA });
      usePendingInvitation.getState().save('ABCD2345');
      await renderScreen(<InviteCodeScreen />);

      await press('Comprobar código');
      await screen.findByText('Ana Pérez');

      expect(repo.previewInvitation).toHaveBeenCalledWith('ABCD2345');
      expect(usePendingInvitation.getState().code).toBeNull();
      await press('Usar otro código');
      expect(screen.getByLabelText('Código de invitación').props.value).toBe('');
    });

    it('si la comprobación falla lo conserva, para corregirlo o reintentar', async () => {
      repo.previewInvitation.mockResolvedValue(fail('invitation_expired'));
      usePendingInvitation.getState().save('ABCD2345');
      await renderScreen(<InviteCodeScreen />);

      await press('Comprobar código');

      expect(await screen.findByText('El código de invitación ha caducado.')).toBeTruthy();
      expect(usePendingInvitation.getState().code).toBe('ABCD2345');
      expect(screen.getByLabelText('Código de invitación').props.value).toBe('ABCD2345');
    });

    it('sin enlace el campo empieza vacío', async () => {
      await renderScreen(<InviteCodeScreen />);

      expect(screen.getByLabelText('Código de invitación').props.value).toBe('');
    });
  });

  it('«Usar otro código» vuelve al formulario y descarta lo guardado', async () => {
    useOnboardingDraft.getState().saveInvitation('ABCD2345', ANA);
    await renderScreen(<InviteCodeScreen />);
    expect(screen.getByText('Ana Pérez')).toBeTruthy();

    await press('Usar otro código');

    expect(screen.getByLabelText('Código de invitación')).toBeTruthy();
    expect(screen.getByLabelText('Código de invitación').props.value).toBe('');
    expect(useOnboardingDraft.getState().invitationCode).toBeNull();
  });

  it.each([
    ['invitation_invalid', 'El código de invitación no es válido.'],
    ['invitation_expired', 'El código de invitación ha caducado.'],
    ['already_linked', 'Ya estás vinculado con un profesional.'],
    ['rate_limited', 'Demasiados intentos. Espera un poco antes de volver a probar.'],
    ['network', 'No hay conexión. Comprueba tu red e inténtalo de nuevo.'],
  ] as const)('el fallo «%s» enseña su texto y se queda en el formulario', async (code, text) => {
    repo.previewInvitation.mockResolvedValue(fail(code));
    await renderScreen(<InviteCodeScreen />);
    await type('Código de invitación', 'ABCD2345');

    await press('Comprobar código');

    expect(await screen.findByText(text)).toBeTruthy();
    expect(screen.getByLabelText('Código de invitación')).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
  });
});

describe('ClientProfileScreen', () => {
  const prepare = () => {
    useOnboardingDraft.getState().chooseRole('client');
    useOnboardingDraft.getState().saveInvitation('ABCD2345', ANA);
  };

  it('sin el rol de cliente vuelve a la elección del rol', async () => {
    await renderScreen(<ClientProfileScreen />);

    expect(mockRedirect).toHaveBeenCalledWith('/role');
  });

  it('sin código vuelve a pedirlo', async () => {
    useOnboardingDraft.getState().chooseRole('client');

    await renderScreen(<ClientProfileScreen />);

    expect(mockRedirect).toHaveBeenCalledWith('/invite-code');
  });

  it('enseña quién invita y pide el nombre', async () => {
    prepare();

    await renderScreen(<ClientProfileScreen />);

    expect(screen.getByText('Invitación de Ana Pérez')).toBeTruthy();
    expect(screen.getByLabelText('Nombre y apellidos')).toBeTruthy();
  });

  it('sin nombre avisa y no avanza', async () => {
    prepare();
    await renderScreen(<ClientProfileScreen />);

    await press('Continuar');

    expect(await screen.findByText('Escribe tu nombre.')).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('guarda el nombre y sigue a los consentimientos', async () => {
    prepare();
    await renderScreen(<ClientProfileScreen />);
    await type('Nombre y apellidos', ' Luis Gómez ');

    await press('Continuar');

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith('/consents');
    });
    expect(useOnboardingDraft.getState().fullName).toBe('Luis Gómez');
  });
});

describe('ConsentsScreen', () => {
  const prepareClient = () => {
    useOnboardingDraft.getState().chooseRole('client');
    useOnboardingDraft.getState().saveInvitation('ABCD2345', ANA);
    useOnboardingDraft.getState().saveClientName('Luis');
  };
  const preparePro = () => {
    useOnboardingDraft.getState().chooseRole('professional');
    useOnboardingDraft
      .getState()
      .saveProfessionalProfile({ fullName: 'Ana', specialties: ['nutrition'] });
  };
  const TERMS = 'Acepto los términos de uso';
  const PRIVACY = 'He leído la política de privacidad';
  const HEALTH = 'Consiento el tratamiento de mis datos de salud';
  const PHOTOS = 'Permito guardar mis fotos de progreso';

  it('con el borrador incompleto vuelve a la elección del rol', async () => {
    await renderScreen(<ConsentsScreen />);

    expect(mockRedirect).toHaveBeenCalledWith('/role');
  });

  it('el cliente ve tres obligatorios y uno opcional, TODOS sin marcar', async () => {
    prepareClient();

    await renderScreen(<ConsentsScreen />);

    for (const name of [TERMS, PRIVACY, HEALTH, PHOTOS]) {
      expect(isChecked(name)).toBe(false);
    }
    expect(screen.getAllByRole('checkbox')).toHaveLength(4);
    expect(screen.getByText('Opcionales')).toBeTruthy();
    expect(screen.getByText(/Puedes cambiarlo cuando quieras desde Ajustes\.$/)).toBeTruthy();
  });

  it('el profesional ve solo los dos obligatorios, sin un apartado de opcionales vacío', async () => {
    preparePro();

    await renderScreen(<ConsentsScreen />);

    for (const name of [TERMS, PRIVACY]) {
      expect(isChecked(name)).toBe(false);
    }
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    expect(screen.getByText('Obligatorios')).toBeTruthy();
    expect(screen.queryByText('Opcionales')).toBeNull();
  });

  it('al profesional no le dice que pueda cambiarlo en Ajustes: los dos hacen falta', async () => {
    preparePro();

    await renderScreen(<ConsentsScreen />);

    expect(screen.getByText(/^Hacen falta los dos para tener una cuenta\./)).toBeTruthy();
    expect(screen.queryByText(/desde Ajustes/)).toBeNull();
  });

  it('cada casilla lleva su explicación como pista', async () => {
    prepareClient();

    await renderScreen(<ConsentsScreen />);

    expect(screen.getByRole('checkbox', { name: HEALTH }).props.accessibilityHint).toContain(
      'Puedes retirar el consentimiento cuando quieras.',
    );
  });

  it.each([
    ['cliente', prepareClient],
    ['profesional', preparePro],
  ])(
    'el %s puede leer cada texto desde su casilla, antes de marcar nada',
    async (_role, prepare) => {
      prepare();

      await renderScreen(<ConsentsScreen />);

      // En el orden en que lo recorre el lector de pantalla: cada casilla y, detrás, su texto.
      expect(
        screen
          .getAllByTestId(/^(consent|legal)-(terms|privacy.*)$/)
          .map((node) => node.props['testID']),
      ).toEqual(['consent-terms', 'legal-terms', 'consent-privacy_policy', 'legal-privacy']);
      expect(screen.getByRole('button', { name: 'Términos de uso' })).toBeEnabled();
      expect(screen.getByRole('button', { name: 'Política de privacidad' })).toBeEnabled();
      expect(isChecked(TERMS)).toBe(false);
      expect(isChecked(PRIVACY)).toBe(false);
    },
  );

  it('no se puede terminar sin los obligatorios', async () => {
    prepareClient();
    await renderScreen(<ConsentsScreen />);
    await toggle(TERMS);
    await toggle(PRIVACY);

    const submit = screen.getByRole('button', { name: 'Completar el alta' });
    expect(submit.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(submit);

    expect(repo.recordConsent).not.toHaveBeenCalled();
    expect(repo.completeOnboarding).not.toHaveBeenCalled();
  });

  it('la opcional no habilita el botón', async () => {
    prepareClient();
    await renderScreen(<ConsentsScreen />);
    await toggle(PHOTOS);

    expect(
      screen.getByRole('button', { name: 'Completar el alta' }).props.accessibilityState,
    ).toMatchObject({ disabled: true });
  });

  it('con los obligatorios registra los consentimientos y completa el alta', async () => {
    prepareClient();
    await renderScreen(<ConsentsScreen />);
    await toggle(TERMS);
    await toggle(PRIVACY);
    await toggle(HEALTH);
    await toggle(PHOTOS);

    await act(async () => {
      await press('Completar el alta');
    });

    await waitFor(() => {
      expect(repo.completeOnboarding).toHaveBeenCalledTimes(1);
    });
    expect(repo.recordConsent.mock.calls).toEqual([
      ['terms', true],
      ['privacy_policy', true],
      ['health_data', true],
      ['progress_photos', true],
    ]);
    expect(repo.completeOnboarding).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'client', fullName: 'Luis', invitationCode: 'ABCD2345' }),
    );
  });

  it('un fallo enseña el texto de su código, no el del servidor, y deja reintentar', async () => {
    preparePro();
    // Sin zona horaria se reintenta una vez más (ver `useCompleteOnboarding`): las dos llamadas fallan.
    repo.completeOnboarding.mockResolvedValue(fail('invalid_onboarding'));
    await renderScreen(<ConsentsScreen />);
    await toggle(TERMS);
    await toggle(PRIVACY);

    await act(async () => {
      await press('Completar el alta');
    });

    expect(
      await screen.findByText(
        'Los datos del alta no son válidos. Revisa tu nombre y vuelve a intentarlo.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cambiar el código' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Completar el alta' })).toBeTruthy();
  });

  it('un fallo del código de invitación ofrece cambiarlo', async () => {
    prepareClient();
    repo.completeOnboarding.mockResolvedValueOnce(fail('invitation_expired'));
    await renderScreen(<ConsentsScreen />);
    await toggle(TERMS);
    await toggle(PRIVACY);
    await toggle(HEALTH);

    await act(async () => {
      await press('Completar el alta');
    });
    expect(await screen.findByText('El código de invitación ha caducado.')).toBeTruthy();
    await press('Cambiar el código');

    expect(useOnboardingDraft.getState().invitationCode).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith('/invite-code');
  });
});
