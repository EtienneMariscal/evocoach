import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { CONSENT_VERSIONS } from '../src/features/onboarding/domain/consents';

/**
 * Lo que la app pide aceptar es lo que la web publica (ADR 0114): si una página se aprueba o cambia de versión y la app sigue con la anterior, nadie
 * aceptaría la nueva. Mientras la página sea un borrador, la app lleva una versión provisional (0.x).
 */
describe.each([
  ['terms', 'terminos'],
  ['privacy_policy', 'privacidad'],
] as const)('la versión de «%s»', (purpose, slug) => {
  const page = readFileSync(join(__dirname, '..', 'web', 'src', 'legal', `${slug}.md`), 'utf8');
  const field = (name: string) => new RegExp(`^${name}: '?([^'\\n]+?)'?$`, 'm').exec(page)?.[1];

  it('es la de su página, o una provisional mientras la página es un borrador', () => {
    const published = field('version');
    expect(published).toMatch(/^[1-9]\d*(\.\d+){0,3}$/);

    if (field('status') === 'borrador') {
      expect(CONSENT_VERSIONS[purpose]).toMatch(/^0\./);
    } else {
      expect(field('status')).toBe('aprobado');
      expect(CONSENT_VERSIONS[purpose]).toBe(published);
    }
  });
});
