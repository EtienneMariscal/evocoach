import { z } from 'zod';

import type { Exercise } from './exercise';

/** Los mismos límites que las restricciones de `exercises` (migración 004): la base de datos sigue siendo la que manda. */
export const EXERCISE_NAME_MAX_LENGTH = 200;
export const EXERCISE_GROUP_MAX_LENGTH = 60;
export const EXERCISE_EQUIPMENT_MAX_LENGTH = 60;
export const EXERCISE_INSTRUCTIONS_MAX_LENGTH = 4000;
export const EXERCISE_VIDEO_URL_MAX_LENGTH = 500;

/**
 * `exercises_video_url_https`: solo https, con un dominio ASCII (con al menos un punto, sin `usuario@` ni barra invertida: nada de
 * `https://youtube.com@otro.example`), puerto opcional y ruta de ASCII imprimible (lo demás va codificado con %).
 */
const VIDEO_URL =
  /^https:\/\/[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+(:[0-9]{1,5})?([/?#][!-~]*)?$/;

/** Lo que hay en los campos del formulario: siempre texto. */
export type ExerciseFormValues = {
  name: string;
  muscleGroup: string;
  equipment: string;
  instructions: string;
  videoUrl: string;
};

export const EMPTY_EXERCISE_FORM: ExerciseFormValues = {
  name: '',
  muscleGroup: '',
  equipment: '',
  instructions: '',
  videoUrl: '',
};

/** Lo que se guarda: sin espacios de más y con los campos vacíos como `null`. */
export type ExerciseInput = {
  readonly name: string;
  readonly muscleGroup: string | null;
  readonly equipment: string | null;
  readonly instructions: string | null;
  readonly videoUrl: string | null;
};

/** Códigos de validación (no textos): la pantalla los traduce con `library:exerciseForm.validation.<código>`. */
export const EXERCISE_FORM_ERROR_CODES = [
  'nameRequired',
  'nameTooLong',
  'muscleGroupTooLong',
  'equipmentTooLong',
  'instructionsTooLong',
  'videoUrlInvalid',
] as const;
export type ExerciseFormErrorCode = (typeof EXERCISE_FORM_ERROR_CODES)[number];

export function isExerciseFormErrorCode(value: unknown): value is ExerciseFormErrorCode {
  return EXERCISE_FORM_ERROR_CODES.some((code) => code === value);
}

/** Los caracteres, no las unidades UTF-16: así cuenta `char_length` en la base de datos. */
const lengthOf = (text: string) => [...text].length;

/** Un texto opcional con tope: vacío vale. */
const optionalText = (max: number, code: ExerciseFormErrorCode) =>
  z
    .string()
    .trim()
    .refine((value) => lengthOf(value) <= max, code);

export const exerciseFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'nameRequired')
    .refine((value) => lengthOf(value) <= EXERCISE_NAME_MAX_LENGTH, 'nameTooLong'),
  muscleGroup: optionalText(EXERCISE_GROUP_MAX_LENGTH, 'muscleGroupTooLong'),
  equipment: optionalText(EXERCISE_EQUIPMENT_MAX_LENGTH, 'equipmentTooLong'),
  instructions: optionalText(EXERCISE_INSTRUCTIONS_MAX_LENGTH, 'instructionsTooLong'),
  videoUrl: z
    .string()
    .trim()
    .refine(
      (value) =>
        value === '' || (lengthOf(value) <= EXERCISE_VIDEO_URL_MAX_LENGTH && VIDEO_URL.test(value)),
      'videoUrlInvalid',
    ),
});

const orNull = (text: string) => {
  const trimmed = text.trim();
  return trimmed === '' ? null : trimmed;
};

/** Los valores del formulario como los guarda la base de datos, o `null` si no pasan la validación. */
export function toExerciseInput(values: ExerciseFormValues): ExerciseInput | null {
  if (!exerciseFormSchema.safeParse(values).success) {
    return null;
  }
  return {
    name: values.name.trim(),
    muscleGroup: orNull(values.muscleGroup),
    equipment: orNull(values.equipment),
    instructions: orNull(values.instructions),
    videoUrl: orNull(values.videoUrl),
  };
}

/** Un ejercicio guardado, en los campos del formulario. */
export function exerciseToFormValues(exercise: Exercise): ExerciseFormValues {
  return {
    name: exercise.name,
    muscleGroup: exercise.muscleGroup ?? '',
    equipment: exercise.equipment ?? '',
    instructions: exercise.instructions ?? '',
    videoUrl: exercise.videoUrl ?? '',
  };
}
