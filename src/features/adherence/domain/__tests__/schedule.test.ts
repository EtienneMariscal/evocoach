import { todayView, type TodayDay, type TodayPlan } from '../../../today/domain/today-plan';
import { workoutView, type WorkoutPlan } from '../../../workouts/domain/routine';
import { isActiveOn, scheduledDayOn, type ScheduleDay, type SchedulePlan } from '../schedule';

type NamedDay = ScheduleDay & { readonly id: string };

const day = (id: string, weekdays: readonly number[] = []): NamedDay => ({ id, weekdays });

const plan = (
  days: readonly NamedDay[],
  overrides: Partial<SchedulePlan<NamedDay>> = {},
): SchedulePlan<NamedDay> => ({
  startsOn: null,
  publishedOn: '2026-12-01',
  days,
  ...overrides,
});

/** Una fecha del plan: la semana del lunes 7 al domingo 13 de diciembre de 2026. */
const MON = '2026-12-07';
const TUE = '2026-12-08';
const WED = '2026-12-09';
const SUN = '2026-12-13';

/** El id del día que toca o `null`, para leer las pruebas de un vistazo. */
function idOn(p: SchedulePlan<NamedDay>, date: string): string | null {
  const result = scheduledDayOn(p, date);
  return result.kind === 'day' ? result.day.id : null;
}

describe('scheduledDayOn · cuándo no toca nada', () => {
  it('un plan sin días no planifica nada', () => {
    expect(scheduledDayOn(plan([]), MON)).toEqual({ kind: 'none' });
  });

  it('una fecha que no existe no planifica nada', () => {
    expect(scheduledDayOn(plan([day('a')]), '2026-02-30')).toEqual({ kind: 'none' });
    expect(scheduledDayOn(plan([day('a')]), 'hoy')).toEqual({ kind: 'none' });
  });

  it('un día anterior a la publicación no cuenta: el cliente aún no tenía el plan', () => {
    const published = plan([day('a')], { publishedOn: '2026-12-05' });
    expect(scheduledDayOn(published, '2026-12-04')).toEqual({ kind: 'none' });
    expect(idOn(published, '2026-12-05')).toBe('a');
  });

  it('antes del día de inicio no toca nada y el día de inicio sí', () => {
    const later = plan([day('a')], { startsOn: '2026-12-10' });
    expect(scheduledDayOn(later, '2026-12-09')).toEqual({ kind: 'none' });
    expect(idOn(later, '2026-12-10')).toBe('a');
  });

  it('con un inicio anterior a la publicación, el día de la publicación ya cuenta pero los anteriores no', () => {
    const backdated = plan([day('a'), day('b')], {
      startsOn: '2026-11-28',
      publishedOn: '2026-12-01',
    });
    expect(scheduledDayOn(backdated, '2026-11-30')).toEqual({ kind: 'none' });
    expect(scheduledDayOn(backdated, '2026-12-01')).toMatchObject({ kind: 'day' });
  });
});

describe('scheduledDayOn · días de la semana', () => {
  const week = plan([day('lun-mie', [1, 3]), day('mar', [2]), day('fin', [6, 7])]);

  it('toca el día cuyo `weekdays` incluye el de la fecha, con su lugar en la lista', () => {
    expect(scheduledDayOn(week, MON)).toMatchObject({ kind: 'day', index: 0 });
    expect(scheduledDayOn(week, TUE)).toMatchObject({ kind: 'day', index: 1 });
    expect(scheduledDayOn(week, WED)).toMatchObject({ kind: 'day', index: 0 });
    expect(scheduledDayOn(week, SUN)).toMatchObject({ kind: 'day', index: 2 });
  });

  it('un día de la semana que ningún día incluye es descanso', () => {
    expect(scheduledDayOn(week, '2026-12-10')).toEqual({ kind: 'none' });
    expect(scheduledDayOn(week, '2026-12-11')).toEqual({ kind: 'none' });
  });

  it('si dos días incluyen el mismo día de la semana, gana el primero', () => {
    const clash = plan([day('uno', [1]), day('dos', [1])]);
    expect(idOn(clash, MON)).toBe('uno');
  });

  it('mientras algún día tenga días de la semana, uno sin ellos no toca nunca', () => {
    const mixed = plan([day('libre'), day('lun', [1])]);
    expect(idOn(mixed, MON)).toBe('lun');
    expect(idOn(mixed, TUE)).toBeNull();
  });

  it('manda el día de la semana aunque el inicio sea otro día', () => {
    const started = plan([day('lun', [1])], { startsOn: '2026-12-03' });
    expect(idOn(started, MON)).toBe('lun');
    expect(idOn(started, TUE)).toBeNull();
  });

  it('con días de la semana, antes del inicio tampoco toca', () => {
    const started = plan([day('lun', [1])], { startsOn: '2026-12-14' });
    expect(idOn(started, MON)).toBeNull();
    expect(idOn(started, '2026-12-14')).toBe('lun');
  });
});

describe('scheduledDayOn · rotación', () => {
  it('sin días de la semana los días rotan desde la publicación', () => {
    const rotating = plan([day('a'), day('b'), day('c')], { publishedOn: MON });
    expect(idOn(rotating, MON)).toBe('a');
    expect(idOn(rotating, TUE)).toBe('b');
    expect(idOn(rotating, WED)).toBe('c');
    expect(idOn(rotating, '2026-12-10')).toBe('a');
    expect(idOn(rotating, '2026-12-16')).toBe('a');
    expect(idOn(rotating, '2026-12-17')).toBe('b');
    expect(idOn(rotating, '2026-12-18')).toBe('c');
  });

  it('con día de inicio, rota desde ese día', () => {
    const rotating = plan([day('a'), day('b'), day('c')], {
      publishedOn: MON,
      startsOn: '2026-12-09',
    });
    expect(scheduledDayOn(rotating, TUE)).toEqual({ kind: 'none' });
    expect(idOn(rotating, WED)).toBe('a');
    expect(idOn(rotating, '2026-12-10')).toBe('b');
    expect(idOn(rotating, '2026-12-11')).toBe('c');
    expect(idOn(rotating, '2026-12-12')).toBe('a');
  });

  it('con un inicio anterior a la publicación, la rotación cuenta desde el inicio', () => {
    const rotating = plan([day('a'), day('b'), day('c')], {
      publishedOn: '2026-12-09',
      startsOn: MON,
    });
    // Del 7 al 9 han pasado 2 días: toca el tercero.
    expect(idOn(rotating, WED)).toBe('c');
    expect(idOn(rotating, '2026-12-10')).toBe('a');
  });

  it('un plan de un solo día es la misma dieta todos los días, desde la publicación', () => {
    const single = plan([day('a')], { publishedOn: MON });
    for (const date of [MON, TUE, '2026-12-20', '2027-03-01']) {
      expect(idOn(single, date)).toBe('a');
    }
  });

  it('un día de inicio que no existe se ignora y cuenta la publicación', () => {
    const rotating = plan([day('a'), day('b')], { publishedOn: MON, startsOn: '2026-02-30' });
    expect(idOn(rotating, MON)).toBe('a');
    expect(idOn(rotating, TUE)).toBe('b');
  });

  it('devuelve el propio día del plan, no una copia', () => {
    const first = day('a');
    const result = scheduledDayOn(plan([first]), MON);
    expect(result.kind === 'day' && result.day === first).toBe(true);
  });
});

describe('scheduledDayOn · misma regla que «Hoy»', () => {
  const todayDay = (id: string, position: number, weekdays: readonly number[]): TodayDay => ({
    id,
    position,
    name: null,
    weekdays,
    meals: [],
  });

  const CONFIGS: readonly {
    readonly name: string;
    readonly weekdays: readonly (readonly number[])[];
    readonly startsOn: string | null;
  }[] = [
    { name: 'sin días', weekdays: [], startsOn: null },
    { name: 'un día', weekdays: [[]], startsOn: null },
    { name: 'tres días que rotan', weekdays: [[], [], []], startsOn: null },
    { name: 'rotan con inicio futuro', weekdays: [[], [], []], startsOn: '2026-12-10' },
    { name: 'rotan con inicio pasado', weekdays: [[], []], startsOn: '2026-11-28' },
    {
      name: 'rotan con inicio el día de publicar',
      weekdays: [[], [], [], []],
      startsOn: '2026-12-01',
    },
    { name: 'días de la semana', weekdays: [[1, 3], [2], [5, 6, 7]], startsOn: null },
    { name: 'días de la semana con inicio futuro', weekdays: [[1], [4]], startsOn: '2026-12-08' },
    { name: 'un día sin fijar y otro fijado', weekdays: [[], [1, 2, 3, 4, 5]], startsOn: null },
  ];

  it.each(CONFIGS)('$name: coincide con `todayView` desde la publicación', (config) => {
    const todayPlan: TodayPlan = {
      id: 'p',
      name: 'Plan',
      startsOn: config.startsOn,
      publishedOn: '2026-12-01',
      days: config.weekdays.map((weekdays, index) => todayDay(`d${index}`, index, weekdays)),
    };
    const schedulePlan: SchedulePlan<ScheduleDay> = {
      startsOn: config.startsOn,
      publishedOn: '2026-12-01',
      days: todayPlan.days,
    };

    // Del día de la publicación en adelante (antes, «Hoy» enseña un día de la rotación y aquí no hay nada planificado).
    for (let offset = 0; offset < 45; offset += 1) {
      const date = new Date(2026, 11, 1 + offset, 12);
      const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      const view = todayView(todayPlan, iso);
      const scheduled = scheduledDayOn(schedulePlan, iso);
      if (view.kind === 'day') {
        expect({ date: iso, ...scheduled }).toMatchObject({
          date: iso,
          kind: 'day',
          index: view.number - 1,
        });
      } else {
        expect({ date: iso, kind: scheduled.kind }).toEqual({ date: iso, kind: 'none' });
      }
    }
  });
});

describe('scheduledDayOn · misma regla que el entreno de «Hoy» con días de la semana', () => {
  // Sin días de la semana «Hoy» no rota (`choose`) y la adherencia tampoco planifica: ver `computeAdherence`.
  const CONFIGS: readonly {
    readonly name: string;
    readonly weekdays: readonly (readonly number[])[];
    readonly startsOn: string | null;
  }[] = [
    { name: 'tres días fijos', weekdays: [[1, 3], [2], [5, 6, 7]], startsOn: null },
    { name: 'días fijos con inicio futuro', weekdays: [[1], [4]], startsOn: '2026-12-08' },
    {
      name: 'dos días con el mismo día de la semana',
      weekdays: [
        [1, 2],
        [2, 3],
      ],
      startsOn: null,
    },
    { name: 'un día sin fijar y otro fijado', weekdays: [[], [1, 2, 3, 4, 5]], startsOn: null },
  ];

  it.each(CONFIGS)('$name: coincide con `workoutView` desde la publicación', (config) => {
    const workoutPlan: WorkoutPlan = {
      id: 'p',
      name: 'Rutina',
      startsOn: config.startsOn,
      publishedOn: '2026-12-01',
      days: config.weekdays.map((weekdays, index) => ({
        id: `d${index}`,
        position: index,
        name: null,
        weekdays,
        exercises: [],
      })),
    };
    const schedulePlan: SchedulePlan<ScheduleDay> = {
      startsOn: config.startsOn,
      publishedOn: '2026-12-01',
      days: workoutPlan.days,
    };

    for (let offset = 0; offset < 45; offset += 1) {
      const date = new Date(2026, 11, 1 + offset, 12);
      const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      const view = workoutView(workoutPlan, iso);
      const scheduled = scheduledDayOn(schedulePlan, iso);
      if (view.kind === 'day') {
        expect({ date: iso, ...scheduled }).toMatchObject({
          date: iso,
          kind: 'day',
          index: view.number - 1,
        });
      } else {
        expect({ date: iso, kind: scheduled.kind }).toEqual({ date: iso, kind: 'none' });
      }
    }
  });
});

describe('isActiveOn · si el día cuenta para el plan', () => {
  it('un plan sin días no cuenta ningún día', () => {
    expect(isActiveOn(plan([]), MON)).toBe(false);
  });

  it('una fecha que no existe no cuenta', () => {
    expect(isActiveOn(plan([day('a')]), '2026-02-30')).toBe(false);
    expect(isActiveOn(plan([day('a')]), 'lunes')).toBe(false);
  });

  it('el día de la publicación cuenta y el anterior no', () => {
    const published = plan([day('a')], { publishedOn: MON });
    expect(isActiveOn(published, '2026-12-06')).toBe(false);
    expect(isActiveOn(published, MON)).toBe(true);
    expect(isActiveOn(published, SUN)).toBe(true);
  });

  it('el día de inicio cuenta y el anterior no, aunque la publicación sea más antigua', () => {
    const starting = plan([day('a')], { publishedOn: '2026-12-01', startsOn: WED });
    expect(isActiveOn(starting, TUE)).toBe(false);
    expect(isActiveOn(starting, WED)).toBe(true);
  });

  it('un inicio que no existe se ignora', () => {
    expect(isActiveOn(plan([day('a')], { startsOn: '2026-13-01' }), MON)).toBe(true);
  });

  it('concuerda con `scheduledDayOn`: donde toca un día, el día cuenta', () => {
    const rotating = plan([day('a'), day('b')], { publishedOn: TUE, startsOn: WED });
    for (const date of [MON, TUE, WED, '2026-12-10', SUN]) {
      if (scheduledDayOn(rotating, date).kind === 'day') {
        expect(isActiveOn(rotating, date)).toBe(true);
      }
    }
    // Con rotación, `scheduledDayOn` solo da `none` por no contar el día: las dos preguntas son la misma.
    for (const date of [MON, TUE, WED, '2026-12-10', SUN]) {
      expect(isActiveOn(rotating, date)).toBe(scheduledDayOn(rotating, date).kind === 'day');
    }
  });
});
