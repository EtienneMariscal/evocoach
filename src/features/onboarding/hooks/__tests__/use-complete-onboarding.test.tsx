import type { QueryClient } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { deviceTimeZone } from '@/core/utils/time-zone';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { onboardingRepository } from '../../data/onboarding-repository';
import type { OnboardingOutcome } from '../../domain/onboarding-outcome';
import { useOnboardingDraft } from '../onboarding-draft-store';
import { onboardingStateKey } from '../use-onboarding-state';
import { useCompleteOnboarding } from '../use-complete-onboarding';

jest.mock('../../data/onboarding-repository', () => ({
  onboardingRepository: {
    readState: jest.fn(),
    previewInvitation: jest.fn(),
    completeOnboarding: jest.fn(),
    recordConsent: jest.fn(),
  },
}));
jest.mock('@/core/utils/time-zone', () => ({ deviceTimeZone: jest.fn() }));

const repo = jest.mocked(onboardingRepository);
const mockTimeZone = jest.mocked(deviceTimeZone);
let client: QueryClient;

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryTestProvider client={client}>{children}</QueryTestProvider>
);

const CLIENT_CHOICES = { terms: true, privacy_policy: true, health_data: true } as const;
const PROFESSIONAL_CHOICES = { terms: true, privacy_policy: true } as const;

const okConsent: OnboardingOutcome = { ok: true };
const fail = (
  error: Extract<OnboardingOutcome, { ok: false }>['error'],
): OnboardingOutcome<never> => ({
  ok: false,
  error,
});

function fillProfessionalDraft() {
  const draft = useOnboardingDraft.getState();
  draft.chooseRole('professional');
  useOnboardingDraft
    .getState()
    .saveProfessionalProfile({ fullName: 'Ana Pérez', specialties: ['nutrition'] });
}

function fillClientDraft() {
  useOnboardingDraft.getState().chooseRole('client');
  useOnboardingDraft
    .getState()
    .saveInvitation('ABCD2345', { fullName: 'Ana', businessName: null, specialties: [] });
  useOnboardingDraft.getState().saveClientName('Luis');
}

async function submit(choices: Parameters<ReturnType<typeof useCompleteOnboarding>['run']>[0]) {
  const { result } = await renderHook(() => useCompleteOnboarding(), { wrapper });
  let outcome: Awaited<ReturnType<typeof result.current.run>> = { ok: true, role: 'client' };
  await act(async () => {
    outcome = await result.current.run(choices);
  });
  return { result, outcome };
}

beforeEach(() => {
  client = createTestQueryClient();
  useSessionStore.setState(LOADING_SESSION);
  useSessionStore.getState().applySession(fakeAuthSession('u-1'));
  useOnboardingDraft.getState().reset();
  mockTimeZone.mockReset().mockReturnValue('Atlantic/Canary');
  repo.recordConsent.mockReset().mockResolvedValue(okConsent);
  repo.completeOnboarding.mockReset().mockResolvedValue({ ok: true, role: 'client' });
});

describe('useCompleteOnboarding: lo que comprueba antes de enviar', () => {
  it('sin sesión es auth y no llama a nada', async () => {
    useSessionStore.getState().applySession(null);
    fillClientDraft();

    const { outcome } = await submit(CLIENT_CHOICES);

    expect(outcome).toEqual({ ok: false, error: 'auth' });
    expect(repo.recordConsent).not.toHaveBeenCalled();
    expect(repo.completeOnboarding).not.toHaveBeenCalled();
  });

  it('sin rol en el borrador es invalid_onboarding', async () => {
    const { outcome } = await submit(CLIENT_CHOICES);

    expect(outcome).toEqual({ ok: false, error: 'invalid_onboarding' });
    expect(repo.completeOnboarding).not.toHaveBeenCalled();
  });

  it('sin los consentimientos obligatorios es consent_missing y no registra ninguno', async () => {
    fillClientDraft();

    const { outcome } = await submit({ terms: true, privacy_policy: true });

    expect(outcome).toEqual({ ok: false, error: 'consent_missing' });
    expect(repo.recordConsent).not.toHaveBeenCalled();
    expect(repo.completeOnboarding).not.toHaveBeenCalled();
  });

  it('con el borrador incompleto es invalid_onboarding', async () => {
    useOnboardingDraft.getState().chooseRole('client');

    const { outcome } = await submit(CLIENT_CHOICES);

    expect(outcome).toEqual({ ok: false, error: 'invalid_onboarding' });
    expect(repo.completeOnboarding).not.toHaveBeenCalled();
  });
});

describe('useCompleteOnboarding: el envío', () => {
  it('registra los consentimientos ANTES de completar el alta', async () => {
    fillClientDraft();
    const order: string[] = [];
    repo.recordConsent.mockImplementation((purpose) => {
      order.push(`consent:${purpose}`);
      return Promise.resolve(okConsent);
    });
    repo.completeOnboarding.mockImplementation(() => {
      order.push('complete');
      return Promise.resolve({ ok: true, role: 'client' });
    });

    await submit({ ...CLIENT_CHOICES, progress_photos: true });

    expect(order).toEqual([
      'consent:terms',
      'consent:privacy_policy',
      'consent:health_data',
      'consent:progress_photos',
      'consent:analytics',
      'complete',
    ]);
    expect(repo.recordConsent).toHaveBeenCalledWith('analytics', false);
  });

  it('el cliente envía el código y no las especialidades', async () => {
    fillClientDraft();

    await submit(CLIENT_CHOICES);

    expect(repo.completeOnboarding).toHaveBeenCalledWith({
      role: 'client',
      fullName: 'Luis',
      invitationCode: 'ABCD2345',
      timeZone: 'Atlantic/Canary',
    });
  });

  it('el profesional envía las especialidades y no el código', async () => {
    fillProfessionalDraft();
    repo.completeOnboarding.mockResolvedValue({ ok: true, role: 'professional' });

    await submit(PROFESSIONAL_CHOICES);

    expect(repo.completeOnboarding).toHaveBeenCalledWith({
      role: 'professional',
      fullName: 'Ana Pérez',
      specialties: ['nutrition'],
      timeZone: 'Atlantic/Canary',
    });
  });

  it('si no se sabe la zona horaria, no la envía', async () => {
    mockTimeZone.mockReturnValue(undefined);
    fillClientDraft();

    await submit(CLIENT_CHOICES);

    const input = repo.completeOnboarding.mock.calls[0]?.[0];
    expect(input).toBeDefined();
    expect(Object.keys(input ?? {})).not.toContain('timeZone');
  });

  it('si un consentimiento falla, se detiene: no registra los siguientes ni completa el alta', async () => {
    fillClientDraft();
    repo.recordConsent.mockResolvedValueOnce(okConsent).mockResolvedValueOnce(fail('network'));

    const { outcome } = await submit(CLIENT_CHOICES);

    expect(outcome).toEqual({ ok: false, error: 'network' });
    expect(repo.recordConsent).toHaveBeenCalledTimes(2);
    expect(repo.completeOnboarding).not.toHaveBeenCalled();
  });

  it('al reintentar no repite los consentimientos que ya se registraron', async () => {
    fillClientDraft();
    repo.recordConsent
      .mockResolvedValueOnce(okConsent)
      .mockResolvedValueOnce(fail('network'))
      .mockResolvedValue(okConsent);
    const { result } = await renderHook(() => useCompleteOnboarding(), { wrapper });

    await act(async () => {
      await result.current.run(CLIENT_CHOICES);
    });
    repo.recordConsent.mockClear();
    await act(async () => {
      await result.current.run(CLIENT_CHOICES);
    });

    expect(repo.recordConsent.mock.calls.map(([purpose]) => purpose)).toEqual([
      'privacy_policy',
      'health_data',
      'progress_photos',
      'analytics',
    ]);
    expect(repo.completeOnboarding).toHaveBeenCalledTimes(1);
  });

  it('si la persona cambia una elección ya registrada, se registra de nuevo con el valor nuevo', async () => {
    fillClientDraft();
    repo.completeOnboarding.mockResolvedValueOnce(fail('network'));
    const { result } = await renderHook(() => useCompleteOnboarding(), { wrapper });

    await act(async () => {
      await result.current.run({ ...CLIENT_CHOICES, analytics: true });
    });
    repo.recordConsent.mockClear();
    await act(async () => {
      await result.current.run({ ...CLIENT_CHOICES, analytics: false });
    });

    expect(repo.recordConsent.mock.calls).toEqual([['analytics', false]]);
  });
});

describe('useCompleteOnboarding: la zona horaria', () => {
  it('si la base de datos la rechaza, reintenta sin ella', async () => {
    fillClientDraft();
    repo.completeOnboarding
      .mockResolvedValueOnce(fail('invalid_onboarding'))
      .mockResolvedValueOnce({ ok: true, role: 'client' });

    const { outcome } = await submit(CLIENT_CHOICES);

    expect(outcome).toEqual({ ok: true, role: 'client' });
    expect(repo.completeOnboarding).toHaveBeenCalledTimes(2);
    const retry = repo.completeOnboarding.mock.calls[1]?.[0];
    expect(Object.keys(retry ?? {})).not.toContain('timeZone');
  });

  it('si sin zona también la rechaza, devuelve invalid_onboarding', async () => {
    fillClientDraft();
    repo.completeOnboarding.mockResolvedValue(fail('invalid_onboarding'));

    const { outcome } = await submit(CLIENT_CHOICES);

    expect(outcome).toEqual({ ok: false, error: 'invalid_onboarding' });
    expect(repo.completeOnboarding).toHaveBeenCalledTimes(2);
  });

  it('sin zona que quitar no reintenta', async () => {
    mockTimeZone.mockReturnValue(undefined);
    fillClientDraft();
    repo.completeOnboarding.mockResolvedValue(fail('invalid_onboarding'));

    await submit(CLIENT_CHOICES);

    expect(repo.completeOnboarding).toHaveBeenCalledTimes(1);
  });

  it('otro fallo no reintenta', async () => {
    fillClientDraft();
    repo.completeOnboarding.mockResolvedValue(fail('invitation_expired'));

    const { outcome } = await submit(CLIENT_CHOICES);

    expect(outcome).toEqual({ ok: false, error: 'invitation_expired' });
    expect(repo.completeOnboarding).toHaveBeenCalledTimes(1);
  });
});

describe('useCompleteOnboarding: el resultado', () => {
  it('al terminar deja el estado del alta en «hecho», con el rol y el nombre', async () => {
    fillProfessionalDraft();
    repo.completeOnboarding.mockResolvedValue({ ok: true, role: 'professional' });

    await submit(PROFESSIONAL_CHOICES);

    expect(client.getQueryData(onboardingStateKey('u-1'))).toEqual({
      completed: true,
      role: 'professional',
      fullName: 'Ana Pérez',
    });
  });

  it('no vacía el borrador (lo hace la puerta al ver «hecho»)', async () => {
    fillClientDraft();

    await submit(CLIENT_CHOICES);

    expect(useOnboardingDraft.getState().role).toBe('client');
  });

  it('un fallo no toca el estado del alta', async () => {
    fillClientDraft();
    repo.completeOnboarding.mockResolvedValue(fail('invitation_invalid'));

    await submit(CLIENT_CHOICES);

    expect(client.getQueryData(onboardingStateKey('u-1'))).toBeUndefined();
  });

  it('«already_onboarded» invalida el estado para que la puerta lo vuelva a leer', async () => {
    fillClientDraft();
    repo.completeOnboarding.mockResolvedValue(fail('already_onboarded'));
    client.setQueryData(onboardingStateKey('u-1'), { completed: false, role: null });
    const invalidate = jest.spyOn(client, 'invalidateQueries');

    const { outcome } = await submit(CLIENT_CHOICES);

    expect(outcome).toEqual({ ok: false, error: 'already_onboarded' });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: onboardingStateKey('u-1') });
  });

  it('expone el fallo de la última acción para la pantalla', async () => {
    fillClientDraft();
    repo.completeOnboarding.mockResolvedValue(fail('already_linked'));

    const { result } = await submit(CLIENT_CHOICES);

    expect(result.current.error).toBe('already_linked');
    expect(result.current.pending).toBe(false);
  });
});
