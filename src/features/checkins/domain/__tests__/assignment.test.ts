import {
  CHECKIN_WEEKDAYS,
  checkAssignment,
  initialChoice,
  isCheckinWeekday,
  type CheckinAssignment,
} from '../assignment';

const CURRENT: CheckinAssignment = { templateId: 't-1', templateName: 'Semanal', weekday: 1 };
const AVAILABLE = ['t-1', 't-2'];

describe('CHECKIN_WEEKDAYS', () => {
  it('son los siete días ISO, del lunes (1) al domingo (7)', () => {
    expect(CHECKIN_WEEKDAYS).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});

describe('isCheckinWeekday', () => {
  it.each([1, 2, 3, 4, 5, 6, 7])('el %i es un día', (day) => {
    expect(isCheckinWeekday(day)).toBe(true);
  });

  it.each([0, 8, -1, 1.5, '1', null, undefined, NaN])('%p no lo es', (value) => {
    expect(isCheckinWeekday(value)).toBe(false);
  });
});

describe('initialChoice', () => {
  it('sin asignación no hay nada elegido', () => {
    expect(initialChoice(null)).toEqual({ templateId: null, weekday: null });
  });

  it('con asignación, la plantilla y el día de ahora', () => {
    expect(initialChoice(CURRENT)).toEqual({ templateId: 't-1', weekday: 1 });
  });
});

describe('checkAssignment', () => {
  it('sin plantilla o sin día falta algo', () => {
    expect(checkAssignment({ templateId: null, weekday: 3 }, null, AVAILABLE)).toEqual({
      state: 'incomplete',
    });
    expect(checkAssignment({ templateId: 't-1', weekday: null }, null, AVAILABLE)).toEqual({
      state: 'incomplete',
    });
    expect(checkAssignment({ templateId: null, weekday: null }, null, AVAILABLE)).toEqual({
      state: 'incomplete',
    });
  });

  it('una plantilla que ya no se ofrece cuenta como no elegida', () => {
    expect(checkAssignment({ templateId: 't-9', weekday: 3 }, null, AVAILABLE)).toEqual({
      state: 'incomplete',
    });
    expect(checkAssignment({ templateId: 't-1', weekday: 3 }, null, [])).toEqual({
      state: 'incomplete',
    });
  });

  it('una elección completa de un cliente sin asignación se puede guardar', () => {
    expect(checkAssignment({ templateId: 't-2', weekday: 5 }, null, AVAILABLE)).toEqual({
      state: 'ready',
      input: { templateId: 't-2', weekday: 5 },
    });
  });

  it('lo mismo que ya está asignado no cambia nada', () => {
    expect(checkAssignment({ templateId: 't-1', weekday: 1 }, CURRENT, AVAILABLE)).toEqual({
      state: 'unchanged',
    });
  });

  it('cambiar solo el día, o solo la plantilla, se puede guardar', () => {
    expect(checkAssignment({ templateId: 't-1', weekday: 2 }, CURRENT, AVAILABLE)).toEqual({
      state: 'ready',
      input: { templateId: 't-1', weekday: 2 },
    });
    expect(checkAssignment({ templateId: 't-2', weekday: 1 }, CURRENT, AVAILABLE)).toEqual({
      state: 'ready',
      input: { templateId: 't-2', weekday: 1 },
    });
  });

  it('el domingo (7) y el lunes (1) son días válidos de un guardado', () => {
    expect(checkAssignment({ templateId: 't-1', weekday: 7 }, null, AVAILABLE).state).toBe('ready');
    expect(checkAssignment({ templateId: 't-1', weekday: 1 }, null, AVAILABLE).state).toBe('ready');
  });
});
