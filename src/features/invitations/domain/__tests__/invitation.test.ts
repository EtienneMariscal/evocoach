import {
  buildInvitationLink,
  formatInvitationCode,
  invitationState,
  isActiveInvitation,
  spellInvitationCode,
  splitInvitations,
  type Invitation,
} from '../invitation';

const NOW = new Date('2026-12-03T12:00:00Z');

function invitation(overrides: Partial<Invitation> = {}): Invitation {
  return {
    id: 'inv-1',
    code: '7K3M9Q2X',
    status: 'pending',
    createdAt: '2026-12-01T10:00:00Z',
    expiresAt: '2026-12-08T10:00:00Z',
    redeemedAt: null,
    ...overrides,
  };
}

describe('invitationState', () => {
  it('una pendiente con la fecha por delante está activa', () => {
    expect(invitationState(invitation(), NOW)).toBe('active');
  });

  it('una pendiente cuya fecha ya pasó está caducada aunque la fila siga «pending»', () => {
    expect(invitationState(invitation({ expiresAt: '2026-12-03T11:59:59Z' }), NOW)).toBe('expired');
  });

  it('justo en el instante de caducar ya no vale (igual que la base de datos: `expires_at <= now()`)', () => {
    expect(invitationState(invitation({ expiresAt: NOW.toISOString() }), NOW)).toBe('expired');
  });

  it('los estados que ya fijó la base de datos mandan sobre la fecha', () => {
    expect(invitationState(invitation({ status: 'redeemed' }), NOW)).toBe('redeemed');
    expect(invitationState(invitation({ status: 'revoked' }), NOW)).toBe('revoked');
    expect(invitationState(invitation({ status: 'expired' }), NOW)).toBe('expired');
    // Una revocada con la fecha por delante sigue revocada, y una canjeada también.
    expect(
      invitationState(invitation({ status: 'revoked', expiresAt: '2027-01-01T00:00:00Z' }), NOW),
    ).toBe('revoked');
  });

  it('solo «active» se comparte y se revoca', () => {
    expect(isActiveInvitation('active')).toBe(true);
    expect(isActiveInvitation('expired')).toBe(false);
    expect(isActiveInvitation('redeemed')).toBe(false);
    expect(isActiveInvitation('revoked')).toBe(false);
  });
});

describe('formatInvitationCode', () => {
  it('parte el código en dos mitades con un guion', () => {
    expect(formatInvitationCode('7K3M9Q2X')).toBe('7K3M-9Q2X');
  });

  it('el guion es inocuo para quien canjea: se quita igual que los espacios', () => {
    // Misma normalización que `normalizeInvitationCode` (onboarding) y `normalize_invitation_code` (SQL).
    expect(formatInvitationCode('7K3M9Q2X').replace(/[\s-]/g, '')).toBe('7K3M9Q2X');
  });

  it('no inventa guiones en lo que no se puede partir', () => {
    expect(formatInvitationCode('')).toBe('');
    expect(formatInvitationCode('7')).toBe('7');
  });
});

describe('buildInvitationLink', () => {
  it('es el App Link del dominio con el código sin guion', () => {
    expect(buildInvitationLink('evocoach.es', '7K3M9Q2X')).toBe(
      'https://evocoach.es/invite/7K3M9Q2X',
    );
  });

  it('escapa lo que no sea de una ruta, para que un código raro no cambie la dirección', () => {
    expect(buildInvitationLink('evocoach.es', '../a?b#c')).toBe(
      'https://evocoach.es/invite/..%2Fa%3Fb%23c',
    );
  });
});

describe('spellInvitationCode', () => {
  it('separa los caracteres para que el lector de pantalla los deletree', () => {
    expect(spellInvitationCode('7K3M9Q2X')).toBe('7 K 3 M 9 Q 2 X');
  });
});

describe('splitInvitations', () => {
  it('separa las activas del resto y ordena cada grupo', () => {
    const soon = invitation({ id: 'soon', expiresAt: '2026-12-04T00:00:00Z' });
    const later = invitation({ id: 'later', expiresAt: '2026-12-09T00:00:00Z' });
    const oldExpired = invitation({
      id: 'old-expired',
      createdAt: '2026-11-01T00:00:00Z',
      expiresAt: '2026-11-08T00:00:00Z',
    });
    const newRevoked = invitation({
      id: 'new-revoked',
      status: 'revoked',
      createdAt: '2026-12-02T00:00:00Z',
    });
    const redeemed = invitation({
      id: 'redeemed',
      status: 'redeemed',
      createdAt: '2026-11-20T00:00:00Z',
    });

    const { active, previous } = splitInvitations(
      [later, oldExpired, newRevoked, soon, redeemed],
      NOW,
    );

    // Activas: la que vence antes, primero (es la que hay que compartir ya).
    expect(active.map((item) => item.id)).toEqual(['soon', 'later']);
    // Anteriores: la más reciente, primero.
    expect(previous.map((item) => item.id)).toEqual(['new-revoked', 'redeemed', 'old-expired']);
  });

  it('con la lista vacía devuelve dos grupos vacíos y no toca la original', () => {
    expect(splitInvitations([], NOW)).toEqual({ active: [], previous: [] });
    const original = [invitation({ id: 'b' }), invitation({ id: 'a', status: 'revoked' })];
    splitInvitations(original, NOW);
    expect(original.map((item) => item.id)).toEqual(['b', 'a']);
  });
});
