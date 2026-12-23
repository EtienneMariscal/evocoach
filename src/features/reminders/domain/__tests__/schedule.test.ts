import { WEEKDAYS, type Reminder } from '../reminder';
import {
  buildSchedule,
  planWeekdays,
  reminderDays,
  soundingDays,
  type PlanCalendar,
  type ReminderDays,
} from '../schedule';

const TODAY = '2026-12-09';

const plan = (
  days: readonly (readonly [weekdays: readonly number[], hasContent: boolean])[],
  startsOn: string | null = null,
): PlanCalendar => ({
  startsOn,
  days: days.map(([weekdays, hasContent]) => ({ weekdays, hasContent })),
});

const reminder = (overrides: Partial<Reminder> = {}): Reminder => ({
  id: 'r1',
  kind: 'workout',
  time: '18:30',
  weekdays: null,
  enabled: true,
  ...overrides,
});

const DAYS: ReminderDays = { meal: WEEKDAYS, workout: [1, 3, 5], weight: WEEKDAYS, checkin: [4] };

describe('planWeekdays', () => {
  it('sin plan o sin días, ninguno', () => {
    expect(planWeekdays(null, TODAY)).toEqual([]);
    expect(planWeekdays(plan([]), TODAY)).toEqual([]);
  });

  it('con días fijados, la unión de los que tienen algo, de lunes a domingo', () => {
    expect(
      planWeekdays(
        plan([
          [[5], true],
          [[1, 3], true],
          [[2], false],
          [[], true],
        ]),
        TODAY,
      ),
    ).toEqual([1, 3, 5]);
  });

  it('un día de la semana repetido es del primero que lo incluye, como en «Hoy»', () => {
    const repeated = plan([
      [[1], false],
      [[1, 2], true],
    ]);
    expect(planWeekdays(repeated, TODAY)).toEqual([2]);
  });

  it('sin días fijados puede tocar cualquiera, si el plan tiene algo', () => {
    expect(
      planWeekdays(
        plan([
          [[], false],
          [[], true],
        ]),
        TODAY,
      ),
    ).toEqual(WEEKDAYS);
    expect(planWeekdays(plan([[[], false]]), TODAY)).toEqual([]);
  });

  it('antes de que empiece, ninguno; desde el día en que empieza, los suyos', () => {
    expect(planWeekdays(plan([[[1], true]], '2026-12-10'), TODAY)).toEqual([]);
    expect(planWeekdays(plan([[[1], true]], TODAY), TODAY)).toEqual([1]);
    expect(planWeekdays(plan([[[1], true]], '2026-12-01'), TODAY)).toEqual([1]);
  });
});

describe('reminderDays', () => {
  it('cada tipo mira lo suyo; el peso no depende de nada', () => {
    expect(
      reminderDays({
        today: TODAY,
        diet: plan([[[1], true]]),
        routine: plan([[[2], true]]),
        checkinWeekday: 3,
      }),
    ).toEqual({ meal: [1], workout: [2], weight: WEEKDAYS, checkin: [3] });
    expect(reminderDays({ today: TODAY, diet: null, routine: null, checkinWeekday: null })).toEqual(
      { meal: [], workout: [], weight: WEEKDAYS, checkin: [] },
    );
  });
});

describe('soundingDays', () => {
  it('los elegidos en que además toca algo', () => {
    expect(soundingDays(reminder(), DAYS)).toEqual([1, 3, 5]);
    expect(soundingDays(reminder({ weekdays: [2, 3] }), DAYS)).toEqual([3]);
    expect(soundingDays(reminder({ weekdays: [2] }), DAYS)).toEqual([]);
    expect(soundingDays(reminder({ kind: 'weight', weekdays: [7] }), DAYS)).toEqual([7]);
  });
});

describe('buildSchedule', () => {
  it('uno por día, y uno solo diario si caen los siete', () => {
    expect(
      buildSchedule([reminder(), reminder({ id: 'r2', kind: 'meal', time: '14:00' })], DAYS),
    ).toEqual([
      { kind: 'workout', time: '18:30', weekday: 1 },
      { kind: 'workout', time: '18:30', weekday: 3 },
      { kind: 'workout', time: '18:30', weekday: 5 },
      { kind: 'meal', time: '14:00', weekday: null },
    ]);
  });

  it('los desactivados y los que no tienen días no se programan', () => {
    expect(
      buildSchedule([reminder({ enabled: false }), reminder({ weekdays: [2] })], DAYS),
    ).toEqual([]);
  });

  it('dos del mismo tipo a la misma hora se juntan; de otro tipo o a otra hora, no', () => {
    const weight = (id: string, time: string, weekdays: Reminder['weekdays']) =>
      reminder({ id, kind: 'weight', time, weekdays });
    expect(
      buildSchedule([weight('a', '08:00', [1, 2]), weight('b', '08:00', [2, 3])], DAYS),
    ).toEqual([1, 2, 3].map((weekday) => ({ kind: 'weight', time: '08:00', weekday })));
    expect(
      buildSchedule(
        [
          weight('a', '08:00', [4]),
          weight('b', '09:00', [4]),
          reminder({ id: 'c', kind: 'checkin', time: '08:00' }),
        ],
        DAYS,
      ),
    ).toEqual([
      { kind: 'weight', time: '08:00', weekday: 4 },
      { kind: 'weight', time: '09:00', weekday: 4 },
      { kind: 'checkin', time: '08:00', weekday: 4 },
    ]);
  });
});
