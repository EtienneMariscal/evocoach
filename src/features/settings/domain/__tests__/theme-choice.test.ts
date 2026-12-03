import { DEFAULT_THEME_CHOICE, THEME_CHOICES, parseThemeChoice } from '../theme-choice';

describe('parseThemeChoice', () => {
  it.each(THEME_CHOICES)('reconoce «%s»', (choice) => {
    expect(parseThemeChoice(choice)).toBe(choice);
  });

  it.each([null, undefined, '', 'Dark', ' dark', 'auto', 1, {}, ['dark']])(
    'con %p devuelve null',
    (raw) => {
      expect(parseThemeChoice(raw)).toBeNull();
    },
  );

  it('el valor por defecto es una de las opciones y sigue al sistema', () => {
    expect(THEME_CHOICES).toContain(DEFAULT_THEME_CHOICE);
    expect(DEFAULT_THEME_CHOICE).toBe('system');
  });
});
