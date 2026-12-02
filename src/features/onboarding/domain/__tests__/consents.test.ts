import {
  CONSENT_PURPOSES,
  consentsFor,
  consentsToRecord,
  hasRequiredConsents,
  type ConsentChoices,
} from '../consents';

describe('consentsFor', () => {
  it('el profesional: términos y privacidad obligatorios, analítica opcional', () => {
    expect(consentsFor('professional')).toEqual({
      required: ['terms', 'privacy_policy'],
      optional: ['analytics'],
    });
  });

  it('el cliente añade el consentimiento de salud (obligatorio) y las fotos (opcional)', () => {
    expect(consentsFor('client')).toEqual({
      required: ['terms', 'privacy_policy', 'health_data'],
      optional: ['progress_photos', 'analytics'],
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
      progress_photos: true,
    };

    expect(consentsToRecord('client', choices)).toEqual([
      { purpose: 'terms', granted: true },
      { purpose: 'privacy_policy', granted: true },
      { purpose: 'health_data', granted: true },
      { purpose: 'progress_photos', granted: true },
      { purpose: 'analytics', granted: false },
    ]);
  });

  it('no registra lo que no es del rol, aunque venga en las elecciones', () => {
    const records = consentsToRecord('professional', {
      terms: true,
      privacy_policy: true,
      health_data: true,
      progress_photos: true,
    });

    expect(records.map((record) => record.purpose)).toEqual([
      'terms',
      'privacy_policy',
      'analytics',
    ]);
  });
});
