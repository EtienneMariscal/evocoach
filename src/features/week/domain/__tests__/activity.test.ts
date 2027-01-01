import { activityPeriod, buildActivity } from '../activity';

// Miércoles 9 de diciembre de 2026: doce semanas atrás empieza el lunes 21 de septiembre.
const TODAY = '2026-12-09';
const done = (localDate: string) => ({ mealId: 'm1', localDate, status: 'done' as const });
const markOn = (activity: ReturnType<typeof buildActivity>, date: string) =>
  activity.rows.flat().find((day) => day.date === date)?.mark;

describe('activityPeriod', () => {
  it('va del lunes de hace once semanas a hoy', () => {
    expect(activityPeriod(TODAY)).toEqual({ from: '2026-09-21', to: TODAY });
    expect(activityPeriod('2026-12-07')).toEqual({ from: '2026-09-21', to: '2026-12-07' });
    expect(activityPeriod('2026-12-13')).toEqual({ from: '2026-09-21', to: '2026-12-13' });
  });

  it('un día que no existe no tiene periodo ni cuadrícula', () => {
    expect(activityPeriod('2026-02-30')).toBeNull();
    expect(buildActivity({ today: 'x', meals: [], workoutDays: [] }).rows).toEqual([]);
  });
});

describe('buildActivity', () => {
  it('son siete filas (lunes a domingo) de doce semanas, de la más antigua a la de hoy', () => {
    const { rows } = buildActivity({ today: TODAY, meals: [], workoutDays: [] });
    expect(rows).toHaveLength(7);
    expect(rows.every((row) => row.length === 12)).toBe(true);
    expect([rows[0]?.[0]?.date, rows[0]?.[11]?.date]).toEqual(['2026-09-21', '2026-12-07']);
    expect(rows[6]?.[11]?.date).toBe('2026-12-13');
    expect(rows.flat().filter((day) => day.isToday)).toEqual([
      { date: TODAY, mark: 'none', isToday: true },
    ]);
  });

  it('entrenar manda sobre las comidas; lo omitido no cuenta y lo que no ha llegado se distingue de no hacer nada', () => {
    const activity = buildActivity({
      today: TODAY,
      meals: [
        done('2026-12-07'),
        done('2026-12-08'),
        done('2026-12-08'),
        { ...done('2026-12-05'), status: 'skipped' },
      ],
      workoutDays: ['2026-12-07', '2026-12-07'],
    });
    expect(markOn(activity, '2026-12-07')).toBe('trained');
    expect(markOn(activity, '2026-12-08')).toBe('meals');
    expect(markOn(activity, '2026-12-05')).toBe('none');
    expect(markOn(activity, TODAY)).toBe('none');
    expect(markOn(activity, '2026-12-10')).toBe('future');
    // Cuenta días, no registros, y un día con las dos cosas cuenta en las dos.
    expect([activity.trainedDays, activity.mealDays]).toEqual([1, 2]);
  });

  it('lo de fuera del periodo no cuenta', () => {
    const activity = buildActivity({
      today: TODAY,
      meals: [done('2026-09-20'), done('2026-12-10')],
      workoutDays: ['2026-09-20', '2026-12-10', '2026-09-21'],
    });
    expect([activity.trainedDays, activity.mealDays]).toEqual([1, 0]);
    expect(markOn(activity, '2026-12-10')).toBe('future');
  });
});
