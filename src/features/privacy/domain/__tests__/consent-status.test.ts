import {
  consentOverview,
  isHealthConsentWithdrawn,
  withConsent,
  type ConsentRecord,
} from '../consent-status';

const T1 = '2026-12-01T10:00:00+00:00';
const T2 = '2026-12-05T10:00:00+00:00';

const record = (
  purpose: ConsentRecord['purpose'],
  granted: boolean,
  at: string = T1,
): ConsentRecord => ({ purpose, granted, at });

describe('consentOverview', () => {
  it('a un cliente le enseña sus tres permisos en el orden del alta, cada uno con lo que dijo y cuándo', () => {
    const overview = consentOverview('client', [
      record('analytics', false, T2),
      record('health_data', true),
      record('terms', true),
      record('privacy_policy', true, T2),
    ]);

    expect(overview.choices).toEqual([
      { purpose: 'health_data', status: 'granted', at: T1 },
      { purpose: 'progress_photos', status: 'unanswered', at: null },
      { purpose: 'analytics', status: 'refused', at: T2 },
    ]);
    expect(overview.accepted).toEqual([record('terms', true), record('privacy_policy', true, T2)]);
  });

  it('a un profesional solo el uso de la app: los datos de salud y las fotos son de sus clientes', () => {
    const overview = consentOverview('professional', [
      record('terms', true),
      record('health_data', false),
      record('progress_photos', true),
    ]);

    expect(overview.choices).toEqual([{ purpose: 'analytics', status: 'unanswered', at: null }]);
    expect(overview.accepted).toEqual([record('terms', true)]);
  });

  it('los términos y la política nunca salen como algo que se pueda retirar', () => {
    for (const role of ['client', 'professional'] as const) {
      const purposes = consentOverview(role, []).choices.map(({ purpose }) => purpose);
      expect(purposes).not.toContain('terms');
      expect(purposes).not.toContain('privacy_policy');
    }
  });

  it('sin nada guardado no dice que se aceptó nada', () => {
    expect(consentOverview('client', []).accepted).toEqual([]);
    expect(consentOverview('client', [record('terms', false)]).accepted).toEqual([]);
  });
});

describe('isHealthConsentWithdrawn', () => {
  it.each([
    ['sin ninguna respuesta', [], false],
    ['dado', [record('health_data', true)], false],
    ['retirado', [record('health_data', false)], true],
    ['retirado otro permiso', [record('health_data', true), record('analytics', false)], false],
    ['solo otro retirado', [record('progress_photos', false)], false],
  ])('%s → %s', (_name, records, expected) => {
    expect(isHealthConsentWithdrawn(records)).toBe(expected);
  });
});

describe('withConsent', () => {
  it('sustituye la respuesta de esa finalidad y deja las demás', () => {
    const before = [record('health_data', true), record('analytics', true)];

    const after = withConsent(before, record('health_data', false, T2));

    expect(after).toHaveLength(2);
    expect(after).toEqual(
      expect.arrayContaining([record('analytics', true), record('health_data', false, T2)]),
    );
    expect(before).toEqual([record('health_data', true), record('analytics', true)]);
  });

  it('añade la que no estaba', () => {
    expect(withConsent([], record('analytics', true))).toEqual([record('analytics', true)]);
  });
});
