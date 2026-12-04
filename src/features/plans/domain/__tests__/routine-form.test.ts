import { EXERCISE_NOTES_MAX_LENGTH, type RoutineExercise } from '../plan-structure';
import {
  DEFAULT_ROUTINE_FORM,
  ROUTINE_FORM_ERROR_CODES,
  formatReps,
  isRoutineFormErrorCode,
  routineFormSchema,
  routineToFormValues,
  toRoutineDetails,
  type RoutineFormValues,
} from '../routine-form';

const form = (overrides: Partial<RoutineFormValues> = {}): RoutineFormValues => ({
  ...DEFAULT_ROUTINE_FORM,
  ...overrides,
});

/** Los errores por campo que da el esquema (el primer código de cada campo). */
function errorsOf(values: RoutineFormValues) {
  const result = routineFormSchema.safeParse(values);
  if (result.success) {
    return {};
  }
  const byField: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const field = String(issue.path[0]);
    byField[field] ??= issue.message;
  }
  return byField;
}

describe('routineFormSchema + toRoutineDetails', () => {
  it('el punto de partida (3 series de 8 a 12) es válido y no lleva descanso, RPE ni nota', () => {
    expect(errorsOf(DEFAULT_ROUTINE_FORM)).toEqual({});
    expect(toRoutineDetails(DEFAULT_ROUTINE_FORM)).toEqual({
      sets: 3,
      repsMin: 8,
      repsMax: 12,
      restSeconds: null,
      targetRpe: null,
      notes: null,
    });
  });

  it('lee todos los campos: descanso en segundos, RPE con coma o punto y la nota sin espacios de los lados', () => {
    const base = form({
      sets: ' 5 ',
      repsMin: '5',
      repsMax: '5',
      rest: '120',
      notes: '  Pausa abajo  ',
    });

    expect(toRoutineDetails({ ...base, rpe: '7,5' })).toEqual({
      sets: 5,
      repsMin: 5,
      repsMax: 5,
      restSeconds: 120,
      targetRpe: 7.5,
      notes: 'Pausa abajo',
    });
    expect(toRoutineDetails({ ...base, rpe: '7.5' })?.targetRpe).toBe(7.5);
  });

  describe('series (1 a 20, enteras)', () => {
    it('acepta los dos extremos', () => {
      expect(toRoutineDetails(form({ sets: '1' }))?.sets).toBe(1);
      expect(toRoutineDetails(form({ sets: '20' }))?.sets).toBe(20);
    });

    it('vacío o solo espacios las pide', () => {
      expect(errorsOf(form({ sets: '' }))).toEqual({ sets: 'setsRequired' });
      expect(errorsOf(form({ sets: '   ' }))).toEqual({ sets: 'setsRequired' });
    });

    it('lo que no es un entero es «setsInvalid» (no se redondea un 3,5 a 4)', () => {
      for (const bad of ['abc', '3,5', '3.5', '-1', '1e1', '3 series', '0x3']) {
        expect(errorsOf(form({ sets: bad }))).toEqual({ sets: 'setsInvalid' });
      }
    });

    it('fuera de 1–20 es «setsRange»', () => {
      for (const out of ['0', '21', '100', '99999999999999999999']) {
        expect(errorsOf(form({ sets: out }))).toEqual({ sets: 'setsRange' });
      }
    });
  });

  describe('repeticiones (1 a 100, mínimo ≤ máximo)', () => {
    it('acepta los extremos y que el mínimo y el máximo coincidan', () => {
      expect(toRoutineDetails(form({ repsMin: '1', repsMax: '100' }))).toMatchObject({
        repsMin: 1,
        repsMax: 100,
      });
      expect(toRoutineDetails(form({ repsMin: '10', repsMax: '10' }))).toMatchObject({
        repsMin: 10,
        repsMax: 10,
      });
    });

    it('con el máximo vacío las repeticiones son las del mínimo', () => {
      expect(toRoutineDetails(form({ repsMin: '10', repsMax: '' }))).toMatchObject({
        repsMin: 10,
        repsMax: 10,
      });
      expect(toRoutineDetails(form({ repsMin: '10', repsMax: '  ' }))).toMatchObject({
        repsMax: 10,
      });
    });

    it('el mínimo es obligatorio, aunque haya máximo', () => {
      expect(errorsOf(form({ repsMin: '', repsMax: '12' }))).toEqual({ repsMin: 'repsRequired' });
      expect(errorsOf(form({ repsMin: '', repsMax: '' }))).toEqual({ repsMin: 'repsRequired' });
    });

    it('un máximo menor que el mínimo es «repsOrder», en el campo del máximo', () => {
      expect(errorsOf(form({ repsMin: '12', repsMax: '8' }))).toEqual({ repsMax: 'repsOrder' });
      expect(errorsOf(form({ repsMin: '10', repsMax: '9' }))).toEqual({ repsMax: 'repsOrder' });
      expect(toRoutineDetails(form({ repsMin: '12', repsMax: '8' }))).toBeNull();
    });

    it('lo que no es un entero es «repsInvalid» y fuera de 1–100, «repsRange», en su campo', () => {
      expect(errorsOf(form({ repsMin: '8,5' }))).toEqual({ repsMin: 'repsInvalid' });
      expect(errorsOf(form({ repsMax: 'doce' }))).toEqual({ repsMax: 'repsInvalid' });
      expect(errorsOf(form({ repsMin: '0' }))).toEqual({ repsMin: 'repsRange' });
      expect(errorsOf(form({ repsMin: '101', repsMax: '' }))).toEqual({ repsMin: 'repsRange' });
      expect(errorsOf(form({ repsMax: '101' }))).toEqual({ repsMax: 'repsRange' });
      expect(errorsOf(form({ repsMax: '0' }))).toEqual({ repsMax: 'repsRange' });
    });

    it('no compara con un mínimo que ya es inválido: solo avisa del mínimo', () => {
      expect(errorsOf(form({ repsMin: 'x', repsMax: '8' }))).toEqual({ repsMin: 'repsInvalid' });
    });
  });

  describe('descanso (0 a 3600 s, opcional)', () => {
    it('vacío es sin descanso y 0 es un descanso de cero segundos', () => {
      expect(toRoutineDetails(form({ rest: '' }))?.restSeconds).toBeNull();
      expect(toRoutineDetails(form({ rest: '0' }))?.restSeconds).toBe(0);
      expect(toRoutineDetails(form({ rest: '3600' }))?.restSeconds).toBe(3600);
    });

    it('lo que no es un entero es «restInvalid» y más de 3600, «restRange»', () => {
      for (const bad of ['1:30', '90,5', '-5', 'a']) {
        expect(errorsOf(form({ rest: bad }))).toEqual({ rest: 'restInvalid' });
      }
      expect(errorsOf(form({ rest: '3601' }))).toEqual({ rest: 'restRange' });
    });
  });

  describe('RPE objetivo (1 a 10, un decimal, opcional)', () => {
    it('vacío es sin RPE y acepta los extremos y los medios puntos', () => {
      expect(toRoutineDetails(form({ rpe: '' }))?.targetRpe).toBeNull();
      expect(toRoutineDetails(form({ rpe: '1' }))?.targetRpe).toBe(1);
      expect(toRoutineDetails(form({ rpe: '10' }))?.targetRpe).toBe(10);
      expect(toRoutineDetails(form({ rpe: '8,5' }))?.targetRpe).toBe(8.5);
    });

    it('redondea a un decimal como numeric(3, 1): 7,25 es 7,3', () => {
      expect(toRoutineDetails(form({ rpe: '7,25' }))?.targetRpe).toBe(7.3);
    });

    it('lo que no es un número es «rpeInvalid» y fuera de 1–10, «rpeRange»', () => {
      for (const bad of ['alto', '7,5,1', '-3', '1e1']) {
        expect(errorsOf(form({ rpe: bad }))).toEqual({ rpe: 'rpeInvalid' });
      }
      for (const out of ['0', '0,9', '10,1', '11']) {
        expect(errorsOf(form({ rpe: out }))).toEqual({ rpe: 'rpeRange' });
      }
    });
  });

  describe('nota (hasta 500 caracteres, opcional)', () => {
    it('vacía o solo espacios es sin nota', () => {
      expect(toRoutineDetails(form({ notes: '' }))?.notes).toBeNull();
      expect(toRoutineDetails(form({ notes: '   ' }))?.notes).toBeNull();
    });

    it('admite exactamente 500 caracteres y rechaza 501 (los caracteres, no las unidades UTF-16)', () => {
      expect(errorsOf(form({ notes: 'a'.repeat(EXERCISE_NOTES_MAX_LENGTH) }))).toEqual({});
      expect(errorsOf(form({ notes: 'a'.repeat(EXERCISE_NOTES_MAX_LENGTH + 1) }))).toEqual({
        notes: 'notesTooLong',
      });
      // 500 emojis son 1000 unidades UTF-16 pero 500 caracteres para `char_length`.
      expect(errorsOf(form({ notes: '💪'.repeat(EXERCISE_NOTES_MAX_LENGTH) }))).toEqual({});
    });

    it('los espacios de los lados no cuentan para el tope', () => {
      const padded = `  ${'a'.repeat(EXERCISE_NOTES_MAX_LENGTH)}  `;
      expect(errorsOf(form({ notes: padded }))).toEqual({});
      expect(toRoutineDetails(form({ notes: padded }))?.notes).toBe(
        'a'.repeat(EXERCISE_NOTES_MAX_LENGTH),
      );
    });
  });

  it('varios campos mal a la vez dan un error en cada uno, y no se guarda nada', () => {
    const bad = form({ sets: '0', repsMin: '', rest: '4000', rpe: '11' });

    expect(errorsOf(bad)).toEqual({
      sets: 'setsRange',
      repsMin: 'repsRequired',
      rest: 'restRange',
      rpe: 'rpeRange',
    });
    expect(toRoutineDetails(bad)).toBeNull();
  });
});

describe('códigos de error', () => {
  it('todos los códigos que devuelve el esquema son del catálogo', () => {
    const everyBad = [
      form({ sets: '' }),
      form({ sets: 'x' }),
      form({ sets: '0' }),
      form({ repsMin: '' }),
      form({ repsMin: 'x' }),
      form({ repsMin: '0' }),
      form({ repsMin: '12', repsMax: '8' }),
      form({ rest: 'x' }),
      form({ rest: '9999' }),
      form({ rpe: 'x' }),
      form({ rpe: '11' }),
      form({ notes: 'a'.repeat(EXERCISE_NOTES_MAX_LENGTH + 1) }),
    ];
    const seen = new Set(everyBad.flatMap((values) => Object.values(errorsOf(values))));

    expect([...seen].sort()).toEqual([...ROUTINE_FORM_ERROR_CODES].sort());
  });

  it('isRoutineFormErrorCode reconoce solo los códigos del catálogo', () => {
    expect(isRoutineFormErrorCode('repsOrder')).toBe(true);
    expect(isRoutineFormErrorCode('quantityRange')).toBe(false);
    expect(isRoutineFormErrorCode(undefined)).toBe(false);
  });
});

describe('routineToFormValues', () => {
  const stored: RoutineExercise = {
    id: 'e1',
    position: 0,
    exerciseId: 'x1',
    exerciseName: 'Press banca',
    sets: 4,
    repsMin: 6,
    repsMax: 8,
    restSeconds: 90,
    targetRpe: 7.5,
    notes: 'Controla la bajada',
    updatedAt: '2026-12-04T10:00:00.000000+00:00',
  };

  it('pone cada detalle en su campo, con coma decimal en el RPE', () => {
    expect(routineToFormValues(stored)).toEqual({
      sets: '4',
      repsMin: '6',
      repsMax: '8',
      rest: '90',
      rpe: '7,5',
      notes: 'Controla la bajada',
    });
  });

  it('lo que falta queda en un campo vacío, no «null» ni «0»', () => {
    expect(
      routineToFormValues({ ...stored, restSeconds: null, targetRpe: null, notes: null }),
    ).toMatchObject({
      rest: '',
      rpe: '',
      notes: '',
    });
  });

  it('un descanso de 0 s se queda como «0» (no como vacío)', () => {
    expect(routineToFormValues({ ...stored, restSeconds: 0 }).rest).toBe('0');
  });

  it('ida y vuelta: lo guardado, editado sin tocar nada, vuelve a ser lo mismo', () => {
    expect(toRoutineDetails(routineToFormValues(stored))).toEqual({
      sets: 4,
      repsMin: 6,
      repsMax: 8,
      restSeconds: 90,
      targetRpe: 7.5,
      notes: 'Controla la bajada',
    });
  });
});

describe('formatReps', () => {
  it('«10» si el mínimo y el máximo coinciden y «8–12» si no', () => {
    expect(formatReps(10, 10)).toBe('10');
    expect(formatReps(8, 12)).toBe('8–12');
  });
});
