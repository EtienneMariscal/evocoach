import {
  isPreferencesChange,
  parseDraft,
  preferenceKinds,
  SUGGESTED_QUIET_HOURS,
  toDraft,
  toggleKind,
  toPreferences,
  toRows,
  type NotificationPreferences,
  type PreferencesDraft,
} from '../notification-preferences';

const NIGHT = { start: '22:00', end: '08:00' };
const ALL_ON: NotificationPreferences = { disabled: [], quiet: null };

const draft = (changes: Partial<PreferencesDraft> = {}): PreferencesDraft => ({
  disabled: [],
  quietOn: true,
  start: '22:00',
  end: '08:00',
  ...changes,
});

describe('preferenceKinds', () => {
  it('cada rol tiene los avisos que puede recibir', () => {
    expect(preferenceKinds('client')).toEqual(['plan_published', 'checkin_due']);
    expect(preferenceKinds('professional')).toEqual(['client_inactive']);
  });
});

describe('toPreferences', () => {
  it('sin filas, todo se recibe y no hay silencio', () => {
    expect(toPreferences([], 'client')).toEqual(ALL_ON);
  });

  it('una fila desactivada es un tipo apagado; la que falta, encendida', () => {
    expect(toPreferences([{ kind: 'checkin_due', enabled: false, quiet: null }], 'client')).toEqual(
      { disabled: ['checkin_due'], quiet: null },
    );
  });

  it('la franja es la del primer tipo que tenga una, en el orden de la tarjeta', () => {
    const other = { start: '14:00', end: '16:00' };
    expect(
      toPreferences(
        [
          { kind: 'checkin_due', enabled: true, quiet: other },
          { kind: 'plan_published', enabled: true, quiet: NIGHT },
        ],
        'client',
      ).quiet,
    ).toEqual(NIGHT);
    expect(
      toPreferences(
        [
          { kind: 'plan_published', enabled: true, quiet: null },
          { kind: 'checkin_due', enabled: true, quiet: other },
        ],
        'client',
      ).quiet,
    ).toEqual(other);
  });

  it('ignora los tipos del otro rol', () => {
    expect(
      toPreferences([{ kind: 'client_inactive', enabled: false, quiet: NIGHT }], 'client'),
    ).toEqual(ALL_ON);
  });
});

describe('toRows', () => {
  it('escribe todos los tipos del rol, con la misma franja', () => {
    expect(toRows({ disabled: ['checkin_due'], quiet: NIGHT }, 'client')).toEqual([
      { kind: 'plan_published', enabled: true, quiet: NIGHT },
      { kind: 'checkin_due', enabled: false, quiet: NIGHT },
    ]);
  });

  it('ida y vuelta', () => {
    const preferences = { disabled: ['client_inactive'], quiet: NIGHT } as const;
    expect(toPreferences(toRows(preferences, 'professional'), 'professional')).toEqual(preferences);
  });
});

describe('toDraft', () => {
  it('propone una franja a quien no tiene, sin activarla', () => {
    expect(toDraft(ALL_ON)).toEqual({ disabled: [], quietOn: false, ...SUGGESTED_QUIET_HOURS });
  });

  it('enseña la guardada', () => {
    const quiet = { start: '14:00', end: '16:30' };
    expect(toDraft({ disabled: ['checkin_due'], quiet })).toEqual({
      disabled: ['checkin_due'],
      quietOn: true,
      ...quiet,
    });
  });
});

describe('toggleKind', () => {
  it('apaga y enciende un tipo sin tocar los demás ni las horas', () => {
    const off = toggleKind(draft({ disabled: ['plan_published'] }), 'checkin_due', false);
    expect(off).toEqual(draft({ disabled: ['plan_published', 'checkin_due'] }));
    expect(toggleKind(off, 'plan_published', true)).toEqual(draft({ disabled: ['checkin_due'] }));
  });

  it('apagar dos veces no lo repite', () => {
    const once = toggleKind(draft(), 'checkin_due', false);
    expect(toggleKind(once, 'checkin_due', false).disabled).toEqual(['checkin_due']);
  });
});

describe('parseDraft', () => {
  it('normaliza las horas', () => {
    expect(parseDraft(draft({ disabled: ['checkin_due'], start: '2230', end: '7' }))).toEqual({
      ok: true,
      preferences: { disabled: ['checkin_due'], quiet: { start: '22:30', end: '07:00' } },
    });
  });

  it('con la franja desactivada no mira las horas', () => {
    const off = draft({ quietOn: false, start: 'x', end: '', disabled: ['checkin_due'] });
    expect(parseDraft(off)).toEqual({
      ok: true,
      preferences: { disabled: ['checkin_due'], quiet: null },
    });
  });

  it.each([
    [{ start: '' }, { start: 'required', end: undefined }],
    [{ start: '  ' }, { start: 'required', end: undefined }],
    [{ start: '25:00' }, { start: 'invalid', end: undefined }],
    [{ end: '' }, { start: undefined, end: 'required' }],
    [{ end: '8:7' }, { start: undefined, end: 'invalid' }],
    [
      { start: '', end: 'x' },
      { start: 'required', end: 'invalid' },
    ],
    [{ end: '22.00' }, { start: undefined, end: 'same' }],
  ])('%j → %j', (changes, errors) => {
    expect(parseDraft(draft(changes))).toEqual({ ok: false, ...errors });
  });
});

describe('isPreferencesChange', () => {
  const saved: NotificationPreferences = { disabled: ['checkin_due'], quiet: NIGHT };

  it('lo mismo que hay guardado no es un cambio, aunque se escriba de otra forma', () => {
    expect(isPreferencesChange(toDraft(saved), saved)).toBe(false);
    expect(isPreferencesChange(draft({ disabled: ['checkin_due'], start: '2200' }), saved)).toBe(
      false,
    );
    expect(isPreferencesChange(toDraft(ALL_ON), ALL_ON)).toBe(false);
  });

  it('el orden en que se apagan no cuenta', () => {
    expect(
      isPreferencesChange(draft({ disabled: ['checkin_due', 'plan_published'] }), {
        disabled: ['plan_published', 'checkin_due'],
        quiet: NIGHT,
      }),
    ).toBe(false);
  });

  it.each<[string, Partial<PreferencesDraft>]>([
    ['un tipo encendido', { disabled: [] }],
    ['un tipo más apagado', { disabled: ['checkin_due', 'plan_published'] }],
    ['otro tipo apagado en su lugar', { disabled: ['plan_published'] }],
    ['el inicio', { disabled: ['checkin_due'], start: '21:00' }],
    ['el fin', { disabled: ['checkin_due'], end: '09:00' }],
    ['quitar la franja', { disabled: ['checkin_due'], quietOn: false }],
  ])('es un cambio: %s', (_name, changes) => {
    expect(isPreferencesChange(draft(changes), saved)).toBe(true);
  });

  it('poner la franja donde no había es un cambio', () => {
    expect(isPreferencesChange(draft(), ALL_ON)).toBe(true);
  });

  it('un borrador con errores no se puede guardar', () => {
    expect(isPreferencesChange(draft({ start: '' }), ALL_ON)).toBe(false);
  });
});
