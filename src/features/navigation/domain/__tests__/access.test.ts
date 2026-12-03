import {
  resolveAccess,
  roleForLogs,
  type AccessInput,
  type AppAccess,
  type OnboardingPhase,
  type SessionPhase,
} from '../access';

const input = (overrides: Partial<AccessInput>): AccessInput => ({
  session: 'signed-in',
  recoveringPassword: false,
  onboarding: 'done',
  role: 'client',
  ...overrides,
});

describe('resolveAccess', () => {
  describe('sin sesión o con la sesión sin saber', () => {
    it.each<[SessionPhase, AppAccess]>([
      ['loading', 'loading'],
      ['signed-out', 'auth'],
      ['failed', 'error'],
    ])('con la sesión «%s» da «%s», sea cual sea el perfil', (session, expected) => {
      // Aunque quedara un perfil leído de antes (caché), sin sesión no se abre ninguna zona de datos.
      expect(resolveAccess(input({ session, onboarding: 'done', role: 'professional' }))).toBe(
        expected,
      );
    });

    it('con la sesión cerrada y recuperando contraseña da «auth»', () => {
      expect(resolveAccess(input({ session: 'signed-out', recoveringPassword: true }))).toBe(
        'auth',
      );
    });
  });

  describe('con sesión', () => {
    it.each<[OnboardingPhase, AppAccess]>([
      ['signed-out', 'auth'],
      ['loading', 'loading'],
      ['error', 'error'],
      ['needed', 'onboarding'],
    ])('con el alta «%s» da «%s»', (onboarding, expected) => {
      expect(resolveAccess(input({ onboarding, role: null }))).toBe(expected);
    });

    it('con el alta completa da la zona del rol', () => {
      expect(resolveAccess(input({ onboarding: 'done', role: 'professional' }))).toBe(
        'professional',
      );
      expect(resolveAccess(input({ onboarding: 'done', role: 'client' }))).toBe('client');
    });

    it('con el alta completa pero sin rol no adivina uno: da «error»', () => {
      expect(resolveAccess(input({ onboarding: 'done', role: null }))).toBe('error');
    });

    it('un rol que sobra no abre su zona si el alta no está completa', () => {
      expect(resolveAccess(input({ onboarding: 'needed', role: 'professional' }))).toBe(
        'onboarding',
      );
      expect(resolveAccess(input({ onboarding: 'loading', role: 'professional' }))).toBe('loading');
    });
  });

  describe('recuperando la contraseña (la sesión ya está abierta)', () => {
    it.each<OnboardingPhase>(['signed-out', 'loading', 'error', 'needed', 'done'])(
      'se queda en «auth» con el alta «%s»',
      (onboarding) => {
        expect(resolveAccess(input({ recoveringPassword: true, onboarding }))).toBe('auth');
      },
    );
  });
});

describe('roleForLogs', () => {
  it.each<[AppAccess, 'professional' | 'client' | null | undefined]>([
    ['professional', 'professional'],
    ['client', 'client'],
    ['auth', null],
    ['onboarding', null],
    ['loading', undefined],
    ['error', undefined],
  ])('en la zona «%s» anota %p', (access, expected) => {
    expect(roleForLogs(access)).toBe(expected);
  });
});
