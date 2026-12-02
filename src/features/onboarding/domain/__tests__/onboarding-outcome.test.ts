import { isInvitationError } from '../onboarding-outcome';

describe('isInvitationError', () => {
  it('solo son del código de invitación los tres que dice el servidor', () => {
    expect(isInvitationError('invitation_invalid')).toBe(true);
    expect(isInvitationError('invitation_expired')).toBe(true);
    expect(isInvitationError('already_linked')).toBe(true);
    expect(isInvitationError('network')).toBe(false);
    expect(isInvitationError('rate_limited')).toBe(false);
  });
});
