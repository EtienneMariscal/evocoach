import { scheduledDayOn } from '@/features/adherence';
import { addDays, WEEKDAYS, type Weekday } from '@/core/utils/local-date';

import { daySchedule, toggleWeekday, weekdayOwner } from '../plan-weekdays';

const day = (id: string, ...weekdays: Weekday[]) => ({ id, weekdays });

describe('daySchedule', () => {
  it('sin días de la semana en todo el plan, ninguno tiene nada que decir', () => {
    expect(daySchedule([day('a'), day('b')], 'a')).toEqual({ kind: 'free' });
  });

  it('en cuanto uno los tiene, el que no los tiene no sale nunca', () => {
    const days = [day('a'), day('b', 2)];
    expect(daySchedule(days, 'a')).toEqual({ kind: 'never' });
    expect(daySchedule(days, 'b')).toEqual({ kind: 'fixed', weekdays: [2], lost: [] });
  });

  it('un día de la semana repetido es del primero de la lista: el segundo lo pierde y sabe con quién', () => {
    const days = [day('a', 1), day('b', 5, 1), day('c', 1, 5)];
    expect(daySchedule(days, 'a')).toEqual({ kind: 'fixed', weekdays: [1], lost: [] });
    expect(daySchedule(days, 'b')).toEqual({
      kind: 'fixed',
      weekdays: [1, 5],
      lost: [{ weekday: 1, dayId: 'a' }],
    });
    expect(daySchedule(days, 'c')).toEqual({
      kind: 'fixed',
      weekdays: [1, 5],
      lost: [
        { weekday: 1, dayId: 'a' },
        { weekday: 5, dayId: 'b' },
      ],
    });
  });

  it('dice lo mismo que la regla con la que se decide qué le toca al cliente', () => {
    const days = [day('a', 1, 2), day('b', 2, 3), day('c'), day('d', 7)];
    const plan = { startsOn: null, publishedOn: '2026-03-02', days };
    // Del lunes 2 al domingo 8 de marzo de 2026.
    for (const weekday of WEEKDAYS) {
      const date = addDays('2026-03-02', weekday - 1) ?? '';
      const comes = days.filter(({ id }) => {
        const schedule = daySchedule(days, id);
        return (
          schedule.kind === 'fixed' &&
          schedule.weekdays.includes(weekday) &&
          !schedule.lost.some((lost) => lost.weekday === weekday)
        );
      });
      const due = scheduledDayOn(plan, date);
      expect(comes).toEqual(due.kind === 'day' ? [due.day] : []);
    }
  });
});

describe('weekdayOwner', () => {
  const days = [day('a', 1), day('b', 1, 2), day('c', 2)];

  it('el primero de los OTROS días que lo tiene, vaya antes o después', () => {
    expect(weekdayOwner(days, 'c', 1)).toBe('a');
    expect(weekdayOwner(days, 'a', 1)).toBe('b');
    expect(weekdayOwner(days, 'a', 2)).toBe('b');
  });

  it('libre si no lo tiene nadie más', () => {
    expect(weekdayOwner(days, 'a', 7)).toBeNull();
    expect(weekdayOwner([day('a', 3)], 'a', 3)).toBeNull();
  });
});

describe('toggleWeekday', () => {
  it('añade y quita, siempre de lunes a domingo y sin repetir', () => {
    expect(toggleWeekday([5], 1, true)).toEqual([1, 5]);
    expect(toggleWeekday([1, 5], 5, true)).toEqual([1, 5]);
    expect(toggleWeekday([1, 5], 1, false)).toEqual([5]);
    expect(toggleWeekday([5], 1, false)).toEqual([5]);
  });
});
