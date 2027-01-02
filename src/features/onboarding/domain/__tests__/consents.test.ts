import {
  CONSENT_PURPOSES,
  CONSENT_VERSIONS,
  consentsFor,
  consentsToRecord,
  consentsToRenew,
  hasRequiredConsents,
  type ConsentChoices,
  type ConsentPurpose,
} from '../consents';
import type { ConsentAnswer } from '../onboarding';

describe('consentsFor', () => {
  it('el profesional: términos y privacidad obligatorios, y nada opcional', () => {
    expect(consentsFor('professional')).toEqual({
      required: ['terms', 'privacy_policy'],
      optional: [],
    });
  });

  it('el cliente añade el consentimiento de salud (obligatorio) y las fotos (opcional)', () => {
    expect(consentsFor('client')).toEqual({
      required: ['terms', 'privacy_policy', 'health_data'],
      optional: ['progress_photos'],
    });
  });

  it('todas las finalidades de cada rol existen y no se repiten', () => {
    for (const role of ['professional', 'client'] as const) {
      const { required, optional } = consentsFor(role);
      const all = [...required, ...optional];
      expect(new Set(all).size).toBe(all.length);
      for (const purpose of all) {
        expect(CONSENT_PURPOSES).toContain(purpose);
      }
    }
  });
});

describe('hasRequiredConsents', () => {
  it('exige TODAS las obligatorias', () => {
    expect(hasRequiredConsents('client', { terms: true, privacy_policy: true })).toBe(false);
    expect(
      hasRequiredConsents('client', { terms: true, privacy_policy: true, health_data: true }),
    ).toBe(true);
  });

  it('una obligatoria en «false» no vale', () => {
    expect(hasRequiredConsents('professional', { terms: true, privacy_policy: false })).toBe(false);
  });

  it('las opcionales no cuentan', () => {
    expect(hasRequiredConsents('professional', { terms: true, privacy_policy: true })).toBe(true);
  });

  it('el profesional no necesita el consentimiento de salud', () => {
    expect(hasRequiredConsents('professional', { terms: true, privacy_policy: true })).toBe(true);
    expect(hasRequiredConsents('client', { terms: true, privacy_policy: true })).toBe(false);
  });
});

describe('consentsToRecord', () => {
  it('registra las obligatorias como dadas y las opcionales con la elección, también el «no»', () => {
    const choices: ConsentChoices = {
      terms: true,
      privacy_policy: true,
      health_data: true,
    };
    const required = [
      { purpose: 'terms', granted: true },
      { purpose: 'privacy_policy', granted: true },
      { purpose: 'health_data', granted: true },
    ];

    expect(consentsToRecord('client', { ...choices, progress_photos: true })).toEqual([
      ...required,
      { purpose: 'progress_photos', granted: true },
    ]);
    expect(consentsToRecord('client', choices)).toEqual([
      ...required,
      { purpose: 'progress_photos', granted: false },
    ]);
  });

  it('no registra lo que no es del rol, aunque venga en las elecciones', () => {
    const records = consentsToRecord('professional', {
      terms: true,
      privacy_policy: true,
      health_data: true,
      progress_photos: true,
    });

    expect(records.map((record) => record.purpose)).toEqual(['terms', 'privacy_policy']);
  });
});

describe('consentsToRenew (ADR 0114)', () => {
  const answer = (purpose: string, version: string, granted = true): ConsentAnswer => ({
    purpose,
    granted,
    version,
  });
  const answersWith = (version: string) =>
    CONSENT_PURPOSES.map((purpose) => answer(purpose, version));
  const publish = (versions: Partial<Record<ConsentPurpose, string>>) => {
    for (const [purpose, version] of Object.entries(versions)) {
      jest.replaceProperty(CONSENT_VERSIONS, purpose as ConsentPurpose, version);
    }
  };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('quien acaba de aceptar las versiones actuales no tiene nada que contestar', () => {
    const current = CONSENT_PURPOSES.map((purpose) => answer(purpose, CONSENT_VERSIONS[purpose]));

    expect(consentsToRenew('client', current)).toEqual([]);
    expect(consentsToRenew('professional', current)).toEqual([]);
  });

  it('sin saber lo que aceptó no pregunta nada', () => {
    expect(consentsToRenew('client', undefined)).toEqual([]);
  });

  it('solo pregunta por lo que ha cambiado', () => {
    publish({ terms: '1.0' });

    expect(consentsToRenew('client', answersWith('0.1'))).toEqual(['terms']);
    expect(consentsToRenew('professional', answersWith('0.1'))).toEqual(['terms']);
  });

  it('al profesional no le pregunta por los permisos del cliente', () => {
    publish({ health_data: '1.0', progress_photos: '1.0' });

    expect(consentsToRenew('professional', answersWith('0.1'))).toEqual([]);
    expect(consentsToRenew('client', answersWith('0.1'))).toEqual([
      'health_data',
      'progress_photos',
    ]);
  });

  it.each([
    ['0.9', '1.0', true],
    ['1.0', '1.1', false],
    ['1.9.3', '2', true],
    // Con una app más vieja que la del otro móvil, lo aceptado es posterior: no se vuelve atrás.
    ['2.0', '1.0', false],
    ['9.0', '10.0', true],
  ])('aceptó la %s y la actual es la %s: preguntar = %s', (accepted, current, asks) => {
    publish({ terms: current, privacy_policy: current });

    expect(consentsToRenew('professional', answersWith(accepted))).toEqual(
      asks ? ['terms', 'privacy_policy'] : [],
    );
  });

  it('un permiso que no dio o que retiró no se pregunta otra vez', () => {
    publish({ health_data: '1.0', progress_photos: '1.0' });

    expect(
      consentsToRenew('client', [
        answer('terms', '0.1'),
        answer('privacy_policy', '0.1'),
        answer('health_data', '0.1', false),
      ]),
    ).toEqual([]);
  });

  it('sin constancia de haber aceptado los términos o la política, los pide', () => {
    expect(consentsToRenew('client', [answer('analytics', '0.1')])).toEqual([
      'terms',
      'privacy_policy',
    ]);
  });
});
