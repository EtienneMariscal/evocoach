import {
  NEW_REMINDER,
  WEEKDAYS,
  parseReminder,
  sortReminders,
  toReminderDraft,
  toggleWeekday,
  type Reminder,
  type ReminderDraft,
} from '../reminder';

const draft = (overrides: Partial<ReminderDraft> = {}): ReminderDraft => ({
  ...NEW_REMINDER,
  time: '18:30',
  ...overrides,
});

const reminder = (id: string, overrides: Partial<Reminder> = {}): Reminder => ({
  id,
  kind: 'workout',
  time: '18:30',
  weekdays: null,
  enabled: true,
  ...overrides,
});

describe('sortReminders', () => {
  it('por hora; a la misma hora, por tipo y luego por id', () => {
    const list = [
      reminder('d', { time: '21:00', kind: 'meal' }),
      reminder('c', { time: '08:00', kind: 'weight' }),
      reminder('b', { time: '08:00', kind: 'meal' }),
      reminder('a', { time: '08:00', kind: 'weight' }),
    ];
    expect(sortReminders(list).map((item) => item.id)).toEqual(['b', 'a', 'c', 'd']);
    expect(list[0]?.id).toBe('d');
  });
});

describe('parseReminder', () => {
  it('uno nuevo propone el entreno todos los días y pide la hora', () => {
    expect(parseReminder(NEW_REMINDER)).toEqual({
      ok: false,
      errors: { time: 'required', weekdays: undefined },
    });
    expect(parseReminder({ ...NEW_REMINDER, time: '1830' })).toEqual({
      ok: true,
      input: { kind: 'workout', time: '18:30', weekdays: null, enabled: true },
    });
  });

  it('algunos días se guardan tal cual, y los siete como «todos»', () => {
    expect(parseReminder(draft({ weekdays: [1, 3], enabled: false }))).toEqual({
      ok: true,
      input: { kind: 'workout', time: '18:30', weekdays: [1, 3], enabled: false },
    });
    expect(parseReminder(draft({ weekdays: WEEKDAYS }))).toMatchObject({
      input: { weekdays: null },
    });
  });

  it('dice qué falta: la hora, los días o las dos cosas', () => {
    expect(parseReminder(draft({ time: '  ' }))).toMatchObject({ errors: { time: 'required' } });
    expect(parseReminder(draft({ time: '25:00' }))).toMatchObject({ errors: { time: 'invalid' } });
    expect(parseReminder(draft({ weekdays: [] }))).toEqual({
      ok: false,
      errors: { time: undefined, weekdays: 'required' },
    });
    expect(parseReminder(draft({ time: 'x', weekdays: [] }))).toEqual({
      ok: false,
      errors: { time: 'invalid', weekdays: 'required' },
    });
  });

  it('en el check-in los días no cuentan: los pone el profesional', () => {
    for (const weekdays of [[], [2]] as const) {
      expect(parseReminder(draft({ kind: 'checkin', weekdays }))).toEqual({
        ok: true,
        input: { kind: 'checkin', time: '18:30', weekdays: null, enabled: true },
      });
    }
  });
});

describe('el borrador', () => {
  it('sale de uno guardado, con los siete días si son todos', () => {
    expect(toReminderDraft(reminder('a', { enabled: false }))).toEqual({
      kind: 'workout',
      time: '18:30',
      weekdays: WEEKDAYS,
      enabled: false,
    });
    expect(toReminderDraft(reminder('a', { weekdays: [2] })).weekdays).toEqual([2]);
  });

  it('marca y desmarca días, siempre de lunes a domingo y sin repetir', () => {
    const base = draft({ weekdays: [3, 5] });
    expect(toggleWeekday(base, 1, true).weekdays).toEqual([1, 3, 5]);
    expect(toggleWeekday(base, 3, true).weekdays).toEqual([3, 5]);
    expect(toggleWeekday(base, 3, false)).toEqual({ ...base, weekdays: [5] });
    expect(toggleWeekday(base, 7, false).weekdays).toEqual([3, 5]);
  });
});
