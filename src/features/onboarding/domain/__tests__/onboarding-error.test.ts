import {
  OnboardingError,
  classifyResultError,
  classifyRpcError,
  isInvitationError,
} from '../onboarding-error';

describe('classifyRpcError', () => {
  it.each(['already_onboarded', 'rate_limited', 'forbidden', 'invalid_onboarding'] as const)(
    'el mensaje estable «%s» es su código',
    (message) => {
      expect(classifyRpcError({ code: 'P0001', message })).toBe(message);
    },
  );

  it('sin red (código vacío) es network', () => {
    expect(classifyRpcError({ code: '', message: 'TypeError: fetch failed' })).toBe('network');
    expect(classifyRpcError({ message: 'x' })).toBe('network');
  });

  it('una restricción o un nulo que no valen en el alta son invalid_onboarding', () => {
    expect(classifyRpcError({ code: '23514', message: 'new row violates check' })).toBe(
      'invalid_onboarding',
    );
    expect(classifyRpcError({ code: '23502', message: 'null value' })).toBe('invalid_onboarding');
  });

  it('sin sesión es auth', () => {
    expect(classifyRpcError({ code: '42501', message: 'permission denied for function' })).toBe(
      'auth',
    );
    expect(classifyRpcError({ code: 'PGRST301', message: 'JWT expired' })).toBe('auth');
  });

  it('lo demás es unknown', () => {
    expect(classifyRpcError({ code: 'XX000', message: 'boom' })).toBe('unknown');
  });

  it('un mensaje como «constructor» no coincide con algo heredado de Object', () => {
    expect(classifyRpcError({ code: 'XX000', message: 'constructor' })).toBe('unknown');
    expect(classifyRpcError({ code: 'XX000', message: 'toString' })).toBe('unknown');
  });
});

describe('classifyResultError', () => {
  it.each(['invitation_invalid', 'invitation_expired', 'already_linked'] as const)(
    'reconoce «%s»',
    (code) => {
      expect(classifyResultError(code)).toBe(code);
    },
  );

  it('cualquier otro valor es unknown', () => {
    expect(classifyResultError('algo_nuevo')).toBe('unknown');
    expect(classifyResultError(undefined)).toBe('unknown');
    expect(classifyResultError(42)).toBe('unknown');
  });
});

describe('isInvitationError', () => {
  it('solo son del código de invitación los tres que dice el servidor', () => {
    expect(isInvitationError('invitation_invalid')).toBe(true);
    expect(isInvitationError('invitation_expired')).toBe(true);
    expect(isInvitationError('already_linked')).toBe(true);
    expect(isInvitationError('network')).toBe(false);
    expect(isInvitationError('rate_limited')).toBe(false);
  });
});

describe('OnboardingError', () => {
  it('lleva el código y nada más', () => {
    const error = new OnboardingError('network');
    expect(error.code).toBe('network');
    expect(error.message).toBe('network');
    expect(error).toBeInstanceOf(Error);
  });
});
