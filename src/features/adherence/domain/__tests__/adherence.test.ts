import {
  ADHERENCE_HIGH_PERCENT,
  ADHERENCE_MEDIUM_PERCENT,
  adherenceLevel,
  computeAdherence,
  weeklyQuotaPlanned,
  type AdherenceInput,
  type Diet,
  type DietDay,
  type MealRecord,
  type Routine,
  type WorkoutRecord,
} from '../adherence';
import { MAX_PERIOD_DAYS, type Period } from '../period';

/** La semana del lunes 7 al domingo 13 de diciembre de 2026. */
const WEEK: Period = { from: '2026-12-07', to: '2026-12-13' };
const MON = '2026-12-07';
const TUE = '2026-12-08';
const WED = '2026-12-09';

const dietDay = (mealIds: readonly string[], weekdays: readonly number[] = []): DietDay => ({
  mealIds,
  weekdays,
});

/** Una dieta de un solo día con las comidas dadas, publicada el lunes: la misma comida cada día. */
const dailyDiet = (mealIds: readonly string[], overrides: Partial<Diet> = {}): Diet => ({
  startsOn: null,
  publishedOn: MON,
  days: [dietDay(mealIds)],
  ...overrides,
});

/** Todos los días de la semana: una rutina que fija lunes a domingo, para tener un entreno planificado cada día. */
const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];

const routineOn = (weekdays: readonly (readonly number[])[], overrides: Partial<Routine> = {}) =>
  ({
    startsOn: null,
    publishedOn: MON,
    days: weekdays.map((days) => ({ weekdays: days })),
    ...overrides,
  }) satisfies Routine;

const done = (mealId: string, localDate: string): MealRecord => ({
  mealId,
  localDate,
  status: 'done',
});
const skipped = (mealId: string, localDate: string): MealRecord => ({
  mealId,
  localDate,
  status: 'skipped',
});
const trained = (localDate: string): WorkoutRecord => ({ localDate, status: 'completed' });

function compute(overrides: Partial<AdherenceInput> = {}) {
  return computeAdherence({
    period: WEEK,
    diet: null,
    routine: null,
    meals: [],
    workouts: [],
    ...overrides,
  });
}

describe('computeAdherence · sin nada planificado', () => {
  it('sin dieta ni rutina no hay adherencia: null, no 0 %', () => {
    expect(compute()).toEqual({
      meals: { planned: 0, done: 0 },
      workouts: { planned: 0, done: 0 },
      planned: 0,
      done: 0,
      ratio: null,
      percent: null,
    });
  });

  it('con registros pero sin plan tampoco hay adherencia', () => {
    const result = compute({ meals: [done('m1', MON)], workouts: [trained(MON)] });
    expect(result.planned).toBe(0);
    expect(result.done).toBe(0);
    expect(result.percent).toBeNull();
  });

  it('una dieta sin comidas o sin días no planifica nada', () => {
    expect(compute({ diet: dailyDiet([]) }).planned).toBe(0);
    expect(compute({ diet: { startsOn: null, publishedOn: MON, days: [] } }).planned).toBe(0);
  });

  it('un periodo vacío (de más a menos) no tiene nada planificado', () => {
    const result = compute({
      period: { from: '2026-12-13', to: '2026-12-07' },
      diet: dailyDiet(['m1']),
    });
    expect(result.planned).toBe(0);
    expect(result.percent).toBeNull();
  });
});

describe('computeAdherence · comidas', () => {
  it('cuenta cada comida de cada día del periodo: 3 comidas × 7 días', () => {
    const result = compute({ diet: dailyDiet(['m1', 'm2', 'm3']) });
    expect(result.meals).toEqual({ planned: 21, done: 0 });
    expect(result.planned).toBe(21);
    expect(result.ratio).toBe(0);
    expect(result.percent).toBe(0);
  });

  it('una comida hecha en su día suma; otro día de la misma comida es otra comida', () => {
    const result = compute({
      diet: dailyDiet(['m1', 'm2']),
      meals: [done('m1', MON), done('m1', TUE), done('m2', MON)],
    });
    expect(result.meals).toEqual({ planned: 14, done: 3 });
  });

  it('todo hecho es 100 %', () => {
    const meals = [
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
    ].map((date) => done('m1', date));
    const result = compute({ diet: dailyDiet(['m1']), meals });
    expect(result.meals).toEqual({ planned: 7, done: 7 });
    expect(result.ratio).toBe(1);
    expect(result.percent).toBe(100);
  });

  it('«saltada» cuenta como planificada y no hecha', () => {
    const result = compute({
      diet: dailyDiet(['m1']),
      meals: [done('m1', MON), skipped('m1', TUE)],
    });
    expect(result.meals).toEqual({ planned: 7, done: 1 });
  });

  it('si una comida tiene un registro «hecha» y otro «saltada» el mismo día, cuenta como hecha', () => {
    const result = compute({
      diet: dailyDiet(['m1']),
      meals: [skipped('m1', MON), done('m1', MON)],
    });
    expect(result.meals.done).toBe(1);
  });

  it('un registro repetido de la misma comida y día cuenta una sola vez', () => {
    const result = compute({
      diet: dailyDiet(['m1']),
      meals: [done('m1', MON), done('m1', MON), done('m1', MON)],
    });
    expect(result.meals).toEqual({ planned: 7, done: 1 });
  });

  it('una comida repetida en la lista del día se planifica una vez', () => {
    const result = compute({ diet: dailyDiet(['m1', 'm1']), meals: [done('m1', MON)] });
    expect(result.meals).toEqual({ planned: 7, done: 1 });
  });

  it('los registros fuera del periodo no cuentan', () => {
    const result = compute({
      diet: dailyDiet(['m1'], { publishedOn: '2026-12-01' }),
      meals: [done('m1', '2026-12-06'), done('m1', '2026-12-14'), done('m1', MON)],
    });
    expect(result.meals).toEqual({ planned: 7, done: 1 });
  });

  it('un registro de una comida que ese día no tocaba no cuenta ni suma', () => {
    const diet: Diet = {
      startsOn: null,
      publishedOn: MON,
      days: [dietDay(['a1'], [1]), dietDay(['b1'], [2])],
    };
    // Lunes toca «a1», martes toca «b1»: «a1» hecha el martes y «b1» hecha el lunes no valen.
    const result = compute({
      diet,
      meals: [done('a1', TUE), done('b1', MON), done('zzz', MON)],
    });
    expect(result.meals).toEqual({ planned: 2, done: 0 });
  });

  it('con días de la semana solo se planifican los días que tocan', () => {
    const diet: Diet = {
      startsOn: null,
      publishedOn: MON,
      days: [dietDay(['l1', 'l2'], [1, 3, 5]), dietDay(['f1'], [6, 7])],
    };
    // Lunes, miércoles y viernes: 2 comidas cada uno; sábado y domingo: 1 cada uno; martes y jueves, descanso.
    const result = compute({
      diet,
      meals: [done('l1', MON), done('l2', WED), done('f1', '2026-12-13')],
    });
    expect(result.meals).toEqual({ planned: 8, done: 3 });
  });

  it('con rotación, cada día toca las comidas de su día del plan', () => {
    const diet: Diet = {
      startsOn: null,
      publishedOn: MON,
      days: [dietDay(['a']), dietDay(['b', 'b2'])],
    };
    // Lun a, mar b b2, mié a, jue b b2, vie a, sáb b b2, dom a → 4 de «a» y 3 días de dos comidas.
    const result = compute({
      diet,
      meals: [done('a', MON), done('b', TUE), done('b2', TUE), done('a', WED)],
    });
    expect(result.meals).toEqual({ planned: 10, done: 4 });
  });

  it('los días anteriores a la publicación no cuentan', () => {
    const result = compute({ diet: dailyDiet(['m1'], { publishedOn: '2026-12-10' }) });
    // Jueves 10 a domingo 13: 4 días.
    expect(result.meals.planned).toBe(4);
  });

  it('antes del día de inicio no se planifica nada', () => {
    const result = compute({ diet: dailyDiet(['m1'], { startsOn: '2026-12-12' }) });
    expect(result.meals.planned).toBe(2);
  });
});

describe('computeAdherence · entrenos', () => {
  it('basta con que UN día fije su día de la semana: manda ese criterio y no hay cuota', () => {
    // Solo el primer día fija el lunes; el segundo no fija ninguno y no toca nunca. Una semana: 1 entreno planificado, no 2.
    const routine = routineOn([[1], []]);

    expect(compute({ routine }).workouts).toEqual({ planned: 1, done: 0 });
    // Entrenar el martes, que no tocaba, no suma; hacerlo el lunes sí.
    expect(compute({ routine, workouts: [trained(TUE)] }).workouts).toEqual({
      planned: 1,
      done: 0,
    });
    expect(compute({ routine, workouts: [trained(MON)] }).workouts).toEqual({
      planned: 1,
      done: 1,
    });
  });

  it('una rutina sin días de la semana planifica su cuota semanal: tantos entrenos como días tiene', () => {
    const result = compute({ routine: routineOn([[], [], []]) });
    expect(result.workouts).toEqual({ planned: 3, done: 0 });
    expect(result.planned).toBe(3);
    expect(result.percent).toBe(0);
  });

  it('la cuota cuenta los días entrenados, no el día de la semana en que se entrena', () => {
    const result = compute({
      routine: routineOn([[], [], []]),
      workouts: [trained(MON), trained(WED), trained('2026-12-13')],
    });
    expect(result.workouts).toEqual({ planned: 3, done: 3 });
    expect(result.percent).toBe(100);
  });

  it('con menos entrenos que la cuota suma solo los hechos', () => {
    const result = compute({
      routine: routineOn([[], [], [], []]),
      workouts: [trained(TUE)],
    });
    expect(result.workouts).toEqual({ planned: 4, done: 1 });
  });

  it('entrenar de más no pasa de la cuota: nunca se supera lo planificado', () => {
    const result = compute({
      routine: routineOn([[], []]),
      workouts: [trained(MON), trained(TUE), trained(WED), trained('2026-12-10')],
    });
    expect(result.workouts).toEqual({ planned: 2, done: 2 });
    expect(result.percent).toBe(100);
  });

  it('dos entrenos el mismo día cuentan un solo día de la cuota', () => {
    const result = compute({
      routine: routineOn([[], [], []]),
      workouts: [trained(MON), trained(MON), trained(MON)],
    });
    expect(result.workouts).toEqual({ planned: 3, done: 1 });
  });

  it('«en curso» y «saltado» no cuentan para la cuota', () => {
    const result = compute({
      routine: routineOn([[], []]),
      workouts: [
        { localDate: MON, status: 'in_progress' },
        { localDate: TUE, status: 'skipped' },
        trained(WED),
      ],
    });
    expect(result.workouts).toEqual({ planned: 2, done: 1 });
  });

  it('los entrenos fuera del periodo o de antes de la publicación no cuentan para la cuota', () => {
    const result = compute({
      routine: routineOn([[], [], []], { publishedOn: '2026-12-09' }),
      workouts: [trained('2026-12-06'), trained(MON), trained(TUE), trained('2026-12-14')],
    });
    // Cinco días cuentan (del 9 al 13): round(3 × 5 / 7) = 2; ninguno de los entrenos cae en ellos.
    expect(result.workouts).toEqual({ planned: 2, done: 0 });
  });

  it('un periodo más corto que una semana prorratea la cuota; siete días son la cuota entera', () => {
    const routine = routineOn([[], [], []]);
    expect(compute({ routine }).workouts.planned).toBe(3);
    expect(compute({ routine, period: { from: MON, to: '2026-12-10' } }).workouts.planned).toBe(2);
    expect(compute({ routine, period: { from: MON, to: TUE } }).workouts.planned).toBe(1);
    expect(compute({ routine, period: { from: MON, to: MON } }).workouts.planned).toBe(0);
  });

  it('un periodo de dos semanas planifica el doble de la cuota', () => {
    const result = compute({
      routine: routineOn([[], [], []], { publishedOn: '2026-12-01' }),
      period: { from: '2026-12-01', to: '2026-12-14' },
      workouts: [trained('2026-12-01'), trained('2026-12-03'), trained('2026-12-08')],
    });
    expect(result.workouts).toEqual({ planned: 6, done: 3 });
  });

  it('sin ningún día que cuente (aún sin publicar) la cuota es 0 y no hay adherencia', () => {
    const result = compute({
      routine: routineOn([[], [], []], { publishedOn: '2026-12-20' }),
      workouts: [trained(MON)],
    });
    expect(result.workouts).toEqual({ planned: 0, done: 0 });
    expect(result.percent).toBeNull();
  });

  it('antes del día de inicio no se planifica cuota', () => {
    const result = compute({ routine: routineOn([[], [], []], { startsOn: '2026-12-11' }) });
    // Del 11 al 13 son 3 días: round(3 × 3 / 7) = 1.
    expect(result.workouts.planned).toBe(1);
  });

  it('una rutina sin días no tiene cuota', () => {
    const result = compute({ routine: routineOn([]), workouts: [trained(MON)] });
    expect(result.workouts).toEqual({ planned: 0, done: 0 });
  });

  it('la cuota suma a la cifra junto a las comidas', () => {
    const result = compute({
      diet: dailyDiet(['m1']),
      routine: routineOn([[], []]),
      meals: [done('m1', MON), done('m1', TUE)],
      workouts: [trained(WED)],
    });
    expect(result.meals).toEqual({ planned: 7, done: 2 });
    expect(result.workouts).toEqual({ planned: 2, done: 1 });
    expect(result.percent).toBe(33);
  });

  it('basta con que UN día fije los días de la semana para que manden: el resto no toca nunca', () => {
    const result = compute({
      routine: routineOn([[], [1, 3]]),
      workouts: [trained(MON), trained(TUE), trained(WED)],
    });
    expect(result.workouts).toEqual({ planned: 2, done: 2 });
  });

  it('con días de la semana solo se planifican esos días', () => {
    const result = compute({ routine: routineOn([[1], [3], [5]]) });
    expect(result.workouts.planned).toBe(3);
  });

  it('un entreno completado en un día que tocaba suma', () => {
    const result = compute({
      routine: routineOn([[1], [3], [5]]),
      workouts: [trained(MON), trained(WED)],
    });
    expect(result.workouts).toEqual({ planned: 3, done: 2 });
    expect(result.percent).toBe(67);
  });

  it('«en curso» y «saltado» no cuentan como hechos', () => {
    const result = compute({
      routine: routineOn([[1], [3]]),
      workouts: [
        { localDate: MON, status: 'in_progress' },
        { localDate: WED, status: 'skipped' },
      ],
    });
    expect(result.workouts).toEqual({ planned: 2, done: 0 });
  });

  it('dos entrenos completados el mismo día cuentan uno solo', () => {
    const result = compute({
      routine: routineOn([[1]]),
      workouts: [trained(MON), trained(MON)],
    });
    expect(result.workouts).toEqual({ planned: 1, done: 1 });
  });

  it('un entreno completado y otro saltado el mismo día cuentan como hecho', () => {
    const result = compute({
      routine: routineOn([[1]]),
      workouts: [{ localDate: MON, status: 'skipped' }, trained(MON)],
    });
    expect(result.workouts.done).toBe(1);
  });

  it('entrenar un día que no tocaba ni suma ni sobra', () => {
    const result = compute({
      routine: routineOn([[1]]),
      workouts: [trained(TUE), trained(WED)],
    });
    expect(result.workouts).toEqual({ planned: 1, done: 0 });
    expect(result.percent).toBe(0);
  });

  it('los entrenos fuera del periodo no cuentan', () => {
    const result = compute({
      routine: routineOn([EVERY_DAY], { publishedOn: '2026-12-01' }),
      workouts: [trained('2026-12-06'), trained('2026-12-14')],
    });
    expect(result.workouts).toEqual({ planned: 7, done: 0 });
  });

  it('los días anteriores a la publicación de la rutina no cuentan', () => {
    const result = compute({ routine: routineOn([EVERY_DAY], { publishedOn: '2026-12-12' }) });
    expect(result.workouts.planned).toBe(2);
  });
});

describe('computeAdherence · comidas y entrenos juntos', () => {
  it('suma las dos cosas en una sola cifra', () => {
    const result = compute({
      diet: dailyDiet(['m1', 'm2']),
      routine: routineOn([[1], [3]]),
      meals: [done('m1', MON), done('m2', MON), done('m1', TUE)],
      workouts: [trained(MON)],
    });
    expect(result.meals).toEqual({ planned: 14, done: 3 });
    expect(result.workouts).toEqual({ planned: 2, done: 1 });
    expect(result.planned).toBe(16);
    expect(result.done).toBe(4);
    expect(result.ratio).toBe(0.25);
    expect(result.percent).toBe(25);
  });

  it('solo con rutina o solo con dieta cuenta lo que haya', () => {
    expect(compute({ diet: dailyDiet(['m1']) }).planned).toBe(7);
    expect(compute({ routine: routineOn([EVERY_DAY]) }).planned).toBe(7);
  });

  it('el periodo de un solo día da la adherencia de ese día', () => {
    const result = computeAdherence({
      period: { from: WED, to: WED },
      diet: dailyDiet(['m1', 'm2', 'm3', 'm4']),
      routine: routineOn([EVERY_DAY]),
      meals: [done('m1', WED), done('m2', WED), done('m3', WED)],
      workouts: [trained(WED)],
    });
    expect(result.planned).toBe(5);
    expect(result.done).toBe(4);
    expect(result.percent).toBe(80);
  });

  it('solo mira los últimos MAX_PERIOD_DAYS días de un periodo larguísimo', () => {
    const result = computeAdherence({
      period: { from: '2020-01-01', to: '2026-12-07' },
      diet: dailyDiet(['m1'], { publishedOn: '2020-01-01' }),
      routine: null,
      meals: [],
      workouts: [],
    });
    expect(result.meals.planned).toBe(MAX_PERIOD_DAYS);
  });
});

describe('computeAdherence · el porcentaje', () => {
  /** Una dieta de `planned` comidas en un solo día, con `doneCount` hechas. */
  function percentOf(doneCount: number, planned: number) {
    const ids = Array.from({ length: planned }, (_, index) => `m${index}`);
    return computeAdherence({
      period: { from: MON, to: MON },
      diet: dailyDiet(ids),
      routine: null,
      meals: ids.slice(0, doneCount).map((id) => done(id, MON)),
      workouts: [],
    });
  }

  it.each([
    [0, 3, 0],
    [1, 3, 33],
    [2, 3, 67],
    [3, 3, 100],
    [7, 9, 78],
    [1, 8, 13],
    [3, 8, 38],
    [1, 200, 1],
    [1, 201, 0],
    [199, 200, 100],
    [1, 1, 100],
  ])('%i de %i es %i %%', (doneCount, planned, percent) => {
    expect(percentOf(doneCount, planned).percent).toBe(percent);
  });

  it('el cociente es exacto, sin redondear', () => {
    expect(percentOf(1, 3).ratio).toBeCloseTo(1 / 3, 12);
    expect(percentOf(2, 8).ratio).toBe(0.25);
  });
});

describe('adherenceLevel', () => {
  it('sin adherencia no hay nivel', () => {
    expect(adherenceLevel(null)).toBe('none');
  });

  it('los umbrales son 80 y 50, con el límite incluido en el nivel de arriba', () => {
    expect(ADHERENCE_HIGH_PERCENT).toBe(80);
    expect(ADHERENCE_MEDIUM_PERCENT).toBe(50);
    expect(adherenceLevel(100)).toBe('high');
    expect(adherenceLevel(80)).toBe('high');
    expect(adherenceLevel(79)).toBe('medium');
    expect(adherenceLevel(50)).toBe('medium');
    expect(adherenceLevel(49)).toBe('low');
    expect(adherenceLevel(0)).toBe('low');
  });
});

describe('weeklyQuotaPlanned', () => {
  it('siete días son exactamente la cuota', () => {
    expect(weeklyQuotaPlanned(3, 7)).toBe(3);
    expect(weeklyQuotaPlanned(5, 7)).toBe(5);
  });

  it('prorratea y redondea: 3 entrenos por semana en 4 días son 2 (1,71)', () => {
    expect(weeklyQuotaPlanned(3, 4)).toBe(2);
    expect(weeklyQuotaPlanned(3, 3)).toBe(1);
    expect(weeklyQuotaPlanned(3, 1)).toBe(0);
  });

  it('dos semanas son el doble', () => {
    expect(weeklyQuotaPlanned(4, 14)).toBe(8);
  });

  it('sin días no hay cuota, ni sin cuota hay entrenos', () => {
    expect(weeklyQuotaPlanned(3, 0)).toBe(0);
    expect(weeklyQuotaPlanned(0, 7)).toBe(0);
  });

  it('el cociente es múltiplo de 1/7: nunca cae en un .5 (el redondeo no es ambiguo)', () => {
    for (let quota = 0; quota <= 14; quota += 1) {
      for (let days = 0; days <= 30; days += 1) {
        // Un empate es que 2·cuota·días / 7 sea un entero IMPAR; 7 es primo, así que sería que 7 divide a cuota·días y entonces
        // cuota·días / 7 es entero y el doble es par.
        const doubled = 2 * quota * days;
        expect(doubled % 7 === 0 && (doubled / 7) % 2 === 1).toBe(false);
        expect(weeklyQuotaPlanned(quota, days)).toBe(Math.round((quota * days) / 7));
      }
    }
  });
});
