import {
  SET_FORM_ERROR_CODES,
  isSetFormErrorCode,
  setFormSchema,
  setToValues,
  toSetInput,
  type SetFormValues,
  isBlank,
} from '../set-form';
import type { SetLog } from '../session';

const values = (overrides: Partial<SetFormValues> = {}): SetFormValues => ({
  weight: '40',
  reps: '8',
  rpe: '',
  ...overrides,
});

/** Los códigos de error que da el esquema para esos valores. */
function codes(input: SetFormValues): string[] {
  const result = setFormSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

describe('setFormSchema · repeticiones', () => {
  it('son obligatorias', () => {
    expect(codes(values({ reps: '' }))).toEqual(['repsRequired']);
    expect(codes(values({ reps: '   ' }))).toEqual(['repsRequired']);
  });

  it('solo enteros', () => {
    expect(codes(values({ reps: '8,5' }))).toEqual(['repsInvalid']);
    expect(codes(values({ reps: '8.5' }))).toEqual(['repsInvalid']);
    expect(codes(values({ reps: 'ocho' }))).toEqual(['repsInvalid']);
    expect(codes(values({ reps: '-3' }))).toEqual(['repsInvalid']);
    expect(codes(values({ reps: '1e2' }))).toEqual(['repsInvalid']);
  });

  it('de 0 a 500, los dos incluidos', () => {
    expect(codes(values({ reps: '0' }))).toEqual([]);
    expect(codes(values({ reps: '500' }))).toEqual([]);
    expect(codes(values({ reps: '501' }))).toEqual(['repsRange']);
  });

  it('admite espacios alrededor', () => {
    expect(codes(values({ reps: ' 12 ' }))).toEqual([]);
  });
});

describe('setFormSchema · carga', () => {
  it('es opcional: vacía = sin carga (peso corporal)', () => {
    expect(codes(values({ weight: '' }))).toEqual([]);
    expect(codes(values({ weight: '  ' }))).toEqual([]);
  });

  it('admite coma o punto', () => {
    expect(codes(values({ weight: '72,5' }))).toEqual([]);
    expect(codes(values({ weight: '72.5' }))).toEqual([]);
  });

  it('rechaza lo que no es un número', () => {
    expect(codes(values({ weight: 'pesado' }))).toEqual(['weightInvalid']);
    expect(codes(values({ weight: '-5' }))).toEqual(['weightInvalid']);
    expect(codes(values({ weight: '1,5,5' }))).toEqual(['weightInvalid']);
  });

  it('de 0 a 1000 kg, los dos incluidos', () => {
    expect(codes(values({ weight: '0' }))).toEqual([]);
    expect(codes(values({ weight: '1000' }))).toEqual([]);
    expect(codes(values({ weight: '1000,01' }))).toEqual(['weightRange']);
    expect(codes(values({ weight: '1001' }))).toEqual(['weightRange']);
  });
});

describe('setFormSchema · RPE', () => {
  it('es opcional', () => {
    expect(codes(values({ rpe: '' }))).toEqual([]);
    expect(codes(values({ rpe: '  ' }))).toEqual([]);
  });

  it('de 1 a 10, los dos incluidos, con coma o punto', () => {
    expect(codes(values({ rpe: '1' }))).toEqual([]);
    expect(codes(values({ rpe: '10' }))).toEqual([]);
    expect(codes(values({ rpe: '7,5' }))).toEqual([]);
    expect(codes(values({ rpe: '7.5' }))).toEqual([]);
    expect(codes(values({ rpe: '0,9' }))).toEqual(['rpeRange']);
    expect(codes(values({ rpe: '0' }))).toEqual(['rpeRange']);
    expect(codes(values({ rpe: '10,1' }))).toEqual(['rpeRange']);
    expect(codes(values({ rpe: '11' }))).toEqual(['rpeRange']);
  });

  it('rechaza lo que no es un número', () => {
    expect(codes(values({ rpe: 'duro' }))).toEqual(['rpeInvalid']);
  });

  it('se mira con el valor ya redondeado a un decimal', () => {
    // 10,04 se guarda como 10,0 (dentro de rango); 10,05 como 10,1 (fuera).
    expect(codes(values({ rpe: '10,04' }))).toEqual([]);
    expect(codes(values({ rpe: '10,05' }))).toEqual(['rpeRange']);
  });
});

describe('setFormSchema · varios errores', () => {
  it('cada campo da el suyo', () => {
    expect(codes(values({ weight: 'x', reps: '', rpe: '99' })).sort()).toEqual(
      ['repsRequired', 'rpeRange', 'weightInvalid'].sort(),
    );
  });
});

describe('isSetFormErrorCode', () => {
  it('reconoce los códigos del esquema y nada más', () => {
    for (const code of SET_FORM_ERROR_CODES) {
      expect(isSetFormErrorCode(code)).toBe(true);
    }
    expect(isSetFormErrorCode('otra cosa')).toBe(false);
    expect(isSetFormErrorCode(undefined)).toBe(false);
  });
});

describe('toSetInput', () => {
  it('lee los tres campos', () => {
    expect(toSetInput(values({ weight: '72,5', reps: '8', rpe: '7,5' }))).toEqual({
      reps: 8,
      weightKg: 72.5,
      rpe: 7.5,
    });
  });

  it('carga y RPE vacíos son null (no 0)', () => {
    expect(toSetInput(values({ weight: '', rpe: '' }))).toEqual({
      reps: 8,
      weightKg: null,
      rpe: null,
    });
  });

  it('la carga cero es cero, no «sin carga»', () => {
    expect(toSetInput(values({ weight: '0' }))?.weightKg).toBe(0);
  });

  it('redondea a centésimas la carga y a décimas el RPE, como la base de datos', () => {
    expect(toSetInput(values({ weight: '72,555', rpe: '7,25' }))).toEqual({
      reps: 8,
      weightKg: 72.56,
      rpe: 7.3,
    });
  });

  it('cero repeticiones es una serie fallida, válida', () => {
    expect(toSetInput(values({ reps: '0' }))?.reps).toBe(0);
  });

  it('lo que no pasa la validación da null', () => {
    expect(toSetInput(values({ reps: '' }))).toBeNull();
    expect(toSetInput(values({ weight: '2000' }))).toBeNull();
    expect(toSetInput(values({ rpe: '11' }))).toBeNull();
  });
});

describe('setToValues', () => {
  const saved = (overrides: Partial<SetLog> = {}): SetLog => ({
    id: 's1',
    routineExerciseId: 'e1',
    setIndex: 1,
    reps: 8,
    weightKg: 72.5,
    rpe: 7.5,
    ...overrides,
  });

  it('una serie sin registrar son campos vacíos', () => {
    expect(setToValues(undefined)).toEqual({ weight: '', reps: '', rpe: '' });
  });

  it('una serie registrada se enseña con coma decimal', () => {
    expect(setToValues(saved())).toEqual({ weight: '72,5', reps: '8', rpe: '7,5' });
  });

  it('sin carga ni RPE, esos campos van vacíos', () => {
    expect(setToValues(saved({ weightKg: null, rpe: null }))).toEqual({
      weight: '',
      reps: '8',
      rpe: '',
    });
  });

  it('la carga cero se enseña como 0', () => {
    expect(setToValues(saved({ weightKg: 0 })).weight).toBe('0');
  });

  it('una carga de mil kilos no lleva separador de miles (se leería como 1)', () => {
    expect(setToValues(saved({ weightKg: 1000 })).weight).toBe('1000');
  });

  it('lo que enseña se vuelve a leer igual', () => {
    const original = saved({ weightKg: 102.25, rpe: 9 });
    expect(toSetInput(setToValues(original))).toEqual({ reps: 8, weightKg: 102.25, rpe: 9 });
  });
});

describe('isBlank', () => {
  it('solo si no hay nada escrito en ningún campo', () => {
    expect(isBlank({ weight: ' ', reps: '', rpe: '' })).toBe(true);
    for (const field of ['weight', 'reps', 'rpe']) {
      expect(isBlank({ weight: '', reps: '', rpe: '', [field]: '0' })).toBe(false);
    }
  });
});
