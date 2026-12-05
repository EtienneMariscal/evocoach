import type { Exercise } from '../exercise';
import { mayHaveMoreExercises, normalizeExerciseQuery, EXERCISE_SEARCH_LIMIT } from '../exercise';
import {
  EMPTY_EXERCISE_FORM,
  EXERCISE_GROUP_MAX_LENGTH,
  EXERCISE_INSTRUCTIONS_MAX_LENGTH,
  EXERCISE_NAME_MAX_LENGTH,
  EXERCISE_VIDEO_URL_MAX_LENGTH,
  exerciseFormSchema,
  exerciseToFormValues,
  isExerciseFormErrorCode,
  toExerciseInput,
  type ExerciseFormValues,
} from '../exercise-form';

const VALID: ExerciseFormValues = {
  name: 'Press de banca',
  muscleGroup: 'Pecho',
  equipment: 'Barra',
  instructions: '',
  videoUrl: '',
};

const form = (overrides: Partial<ExerciseFormValues>): ExerciseFormValues => ({
  ...VALID,
  ...overrides,
});

/** El código del primer error de cada campo con aviso. */
function errorsOf(values: ExerciseFormValues): Record<string, string> {
  const result = exerciseFormSchema.safeParse(values);
  const errors: Record<string, string> = {};
  if (!result.success) {
    for (const issue of result.error.issues) {
      errors[String(issue.path[0])] ??= issue.message;
    }
  }
  return errors;
}

describe('exerciseFormSchema', () => {
  it('acepta un ejercicio completo y uno con solo el nombre', () => {
    expect(errorsOf(VALID)).toEqual({});
    expect(errorsOf(form({ muscleGroup: '', equipment: '' }))).toEqual({});
    expect(errorsOf({ ...EMPTY_EXERCISE_FORM, name: 'Plancha' })).toEqual({});
  });

  it('el nombre es obligatorio (también de solo espacios)', () => {
    expect(errorsOf(EMPTY_EXERCISE_FORM)).toEqual({ name: 'nameRequired' });
    expect(errorsOf(form({ name: '   ' }))).toEqual({ name: 'nameRequired' });
  });

  it('los topes se cuentan en caracteres y no en unidades UTF-16', () => {
    expect(errorsOf(form({ name: 'a'.repeat(EXERCISE_NAME_MAX_LENGTH) }))).toEqual({});
    expect(errorsOf(form({ name: 'a'.repeat(EXERCISE_NAME_MAX_LENGTH + 1) }))).toEqual({
      name: 'nameTooLong',
    });
    expect(errorsOf(form({ name: '😀'.repeat(EXERCISE_NAME_MAX_LENGTH) }))).toEqual({});
    expect(errorsOf(form({ muscleGroup: 'g'.repeat(EXERCISE_GROUP_MAX_LENGTH + 1) }))).toEqual({
      muscleGroup: 'muscleGroupTooLong',
    });
    expect(errorsOf(form({ equipment: 'e'.repeat(61) }))).toEqual({
      equipment: 'equipmentTooLong',
    });
    expect(errorsOf(form({ instructions: 'i'.repeat(EXERCISE_INSTRUCTIONS_MAX_LENGTH) }))).toEqual(
      {},
    );
    expect(
      errorsOf(form({ instructions: 'i'.repeat(EXERCISE_INSTRUCTIONS_MAX_LENGTH + 1) })),
    ).toEqual({ instructions: 'instructionsTooLong' });
  });

  describe('enlace al vídeo (el CHECK exercises_video_url_https)', () => {
    const ok = (videoUrl: string) => errorsOf(form({ videoUrl }));

    it('acepta https con dominio, puerto, ruta, consulta y fragmento', () => {
      expect(ok('')).toEqual({});
      expect(ok('https://www.youtube.com/watch?v=abc123')).toEqual({});
      expect(ok('https://youtu.be/abc123#t=10')).toEqual({});
      expect(ok('https://ejemplo.es:8443/ruta/video.mp4')).toEqual({});
      expect(ok('  https://ejemplo.es  ')).toEqual({});
    });

    it('rechaza lo que no es https o no es un dominio con punto', () => {
      for (const url of [
        'http://ejemplo.es',
        'ftp://ejemplo.es',
        'ejemplo.es',
        'https://',
        'https://localhost',
        'https://ejemplo',
        'javascript:alert(1)',
      ]) {
        expect(ok(url)).toEqual({ videoUrl: 'videoUrlInvalid' });
      }
    });

    it('rechaza usuario@, barra invertida, espacios y dominios no ASCII', () => {
      for (const url of [
        'https://youtube.com@otro.example',
        'https://ejemplo.es\\ruta',
        'https://ejemplo.es/ruta con espacios',
        'https://ejemplo.es/ñandú',
        'https://ejemplo.es/ru\nta',
        'https://-ejemplo.es',
        'https://ejemplo-.es',
        'https://ejemplo.es:123456',
      ]) {
        expect(ok(url)).toEqual({ videoUrl: 'videoUrlInvalid' });
      }
    });

    it('tiene tope de longitud', () => {
      const path = (length: number) =>
        `https://ejemplo.es/${'a'.repeat(length - 'https://ejemplo.es/'.length)}`;
      expect(ok(path(EXERCISE_VIDEO_URL_MAX_LENGTH))).toEqual({});
      expect(ok(path(EXERCISE_VIDEO_URL_MAX_LENGTH + 1))).toEqual({ videoUrl: 'videoUrlInvalid' });
    });
  });
});

describe('toExerciseInput', () => {
  it('recorta los textos y deja los vacíos como null', () => {
    expect(
      toExerciseInput(
        form({ name: '  Plancha  ', muscleGroup: ' Abdomen ', equipment: '   ', videoUrl: '' }),
      ),
    ).toEqual({
      name: 'Plancha',
      muscleGroup: 'Abdomen',
      equipment: null,
      instructions: null,
      videoUrl: null,
    });
  });

  it('conserva las instrucciones (con saltos de línea) y el enlace recortado', () => {
    expect(
      toExerciseInput(
        form({ instructions: ' Baja la barra.\nSube. ', videoUrl: ' https://youtu.be/x1 ' }),
      ),
    ).toMatchObject({ instructions: 'Baja la barra.\nSube.', videoUrl: 'https://youtu.be/x1' });
  });

  it('devuelve null si el formulario no es válido', () => {
    expect(toExerciseInput(EMPTY_EXERCISE_FORM)).toBeNull();
    expect(toExerciseInput(form({ videoUrl: 'http://ejemplo.es' }))).toBeNull();
  });
});

describe('exerciseToFormValues', () => {
  const exercise: Exercise = {
    id: 'e-1',
    name: 'Press de banca',
    muscleGroup: 'Pecho',
    equipment: null,
    instructions: null,
    videoUrl: 'https://youtu.be/x1',
    source: 'custom',
    isOwn: true,
  };

  it('los nulos son campos vacíos', () => {
    expect(exerciseToFormValues(exercise)).toEqual({
      name: 'Press de banca',
      muscleGroup: 'Pecho',
      equipment: '',
      instructions: '',
      videoUrl: 'https://youtu.be/x1',
    });
  });

  it('un ejercicio sin ningún dato opcional deja los cuatro campos vacíos', () => {
    expect(
      exerciseToFormValues({
        ...exercise,
        muscleGroup: null,
        equipment: null,
        instructions: null,
        videoUrl: null,
      }),
    ).toEqual({
      name: 'Press de banca',
      muscleGroup: '',
      equipment: '',
      instructions: '',
      videoUrl: '',
    });
  });

  it('un ejercicio con todos los datos los pasa tal cual', () => {
    expect(
      exerciseToFormValues({
        ...exercise,
        muscleGroup: 'Pecho',
        equipment: 'Barra',
        instructions: 'Baja controlado.',
        videoUrl: 'https://youtu.be/x1',
      }),
    ).toEqual({
      name: 'Press de banca',
      muscleGroup: 'Pecho',
      equipment: 'Barra',
      instructions: 'Baja controlado.',
      videoUrl: 'https://youtu.be/x1',
    });
  });

  it('ida y vuelta: lo que sale del ejercicio se guarda igual', () => {
    expect(toExerciseInput(exerciseToFormValues(exercise))).toEqual({
      name: 'Press de banca',
      muscleGroup: 'Pecho',
      equipment: null,
      instructions: null,
      videoUrl: 'https://youtu.be/x1',
    });
  });
});

describe('isExerciseFormErrorCode', () => {
  it('reconoce los códigos y nada más', () => {
    expect(isExerciseFormErrorCode('videoUrlInvalid')).toBe(true);
    expect(isExerciseFormErrorCode('Required')).toBe(false);
    expect(isExerciseFormErrorCode(undefined)).toBe(false);
  });
});

describe('búsqueda', () => {
  it('normaliza el texto como la de alimentos', () => {
    expect(normalizeExerciseQuery('  press   banca ')).toBe('press banca');
  });

  it('avisa de que puede haber más cuando la lista llena el tope', () => {
    const one: Exercise = {
      id: 'x',
      name: 'x',
      muscleGroup: null,
      equipment: null,
      instructions: null,
      videoUrl: null,
      source: 'seed',
      isOwn: false,
    };
    expect(mayHaveMoreExercises(Array.from({ length: EXERCISE_SEARCH_LIMIT }, () => one))).toBe(
      true,
    );
    expect(mayHaveMoreExercises(Array.from({ length: EXERCISE_SEARCH_LIMIT - 1 }, () => one))).toBe(
      false,
    );
  });
});
