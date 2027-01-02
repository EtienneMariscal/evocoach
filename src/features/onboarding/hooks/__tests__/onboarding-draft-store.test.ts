import { EMPTY_DRAFT, type ProfessionalPreview } from '../../domain/onboarding';
import { useOnboardingDraft } from '../onboarding-draft-store';

const preview: ProfessionalPreview = {
  fullName: 'Ana Pérez',
  businessName: null,
  specialties: ['nutrition'],
};

beforeEach(() => {
  useOnboardingDraft.getState().reset();
});

describe('useOnboardingDraft', () => {
  it('empieza vacío', () => {
    expect(useOnboardingDraft.getState()).toMatchObject({ ...EMPTY_DRAFT, recordedConsents: {} });
  });

  it('guarda lo que se va rellenando', () => {
    const draft = useOnboardingDraft.getState();

    draft.chooseRole('professional');
    useOnboardingDraft
      .getState()
      .saveProfessionalProfile({ fullName: 'Ana', specialties: ['nutrition', 'training'] });

    expect(useOnboardingDraft.getState()).toMatchObject({
      role: 'professional',
      fullName: 'Ana',
      specialties: ['nutrition', 'training'],
    });
  });

  it('guarda el código y a quien invita, y los puede descartar', () => {
    useOnboardingDraft.getState().chooseRole('client');
    useOnboardingDraft.getState().saveInvitation('ABCD2345', preview);
    expect(useOnboardingDraft.getState()).toMatchObject({
      invitationCode: 'ABCD2345',
      professional: preview,
    });

    useOnboardingDraft.getState().clearInvitation();

    expect(useOnboardingDraft.getState()).toMatchObject({
      role: 'client',
      invitationCode: null,
      professional: null,
    });
  });

  it('elegir otra vez el mismo rol no borra nada', () => {
    useOnboardingDraft.getState().chooseRole('client');
    useOnboardingDraft.getState().saveInvitation('ABCD2345', preview);
    useOnboardingDraft.getState().saveClientName('Luis');

    useOnboardingDraft.getState().chooseRole('client');

    expect(useOnboardingDraft.getState()).toMatchObject({
      fullName: 'Luis',
      invitationCode: 'ABCD2345',
    });
  });

  it('cambiar de rol descarta lo del otro', () => {
    useOnboardingDraft.getState().chooseRole('client');
    useOnboardingDraft.getState().saveInvitation('ABCD2345', preview);
    useOnboardingDraft.getState().saveClientName('Luis');
    useOnboardingDraft.getState().markConsentRecorded('terms', true);

    useOnboardingDraft.getState().chooseRole('professional');

    expect(useOnboardingDraft.getState()).toMatchObject({
      role: 'professional',
      fullName: '',
      invitationCode: null,
      professional: null,
      recordedConsents: {},
    });
  });

  it('recuerda los consentimientos ya registrados, con su valor', () => {
    useOnboardingDraft.getState().markConsentRecorded('terms', true);
    useOnboardingDraft.getState().markConsentRecorded('progress_photos', false);

    expect(useOnboardingDraft.getState().recordedConsents).toEqual({
      terms: true,
      progress_photos: false,
    });
  });

  it('reset lo deja todo como al principio', () => {
    useOnboardingDraft.getState().chooseRole('client');
    useOnboardingDraft.getState().saveInvitation('ABCD2345', preview);
    useOnboardingDraft.getState().markConsentRecorded('terms', true);

    useOnboardingDraft.getState().reset();

    expect(useOnboardingDraft.getState()).toMatchObject({ ...EMPTY_DRAFT, recordedConsents: {} });
  });
});
