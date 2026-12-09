/** Los estados de `completion_status` en la base: hecha u omitida. «Marcar hecha» (T5.2) solo crea `done`. */
export const COMPLETION_STATUSES = ['done', 'skipped'] as const;
export type CompletionStatus = (typeof COMPLETION_STATUSES)[number];

/** Lo que el cliente marcó de una comida de su dieta en un día (una fila de `meal_completions`). */
export type MealCompletion = {
  /** UUIDv7 que genera el dispositivo: la clave de la fila y de su idempotencia. */
  readonly id: string;
  readonly mealId: string;
  readonly status: CompletionStatus;
};

/** Una marca con su día: lo que se lee de un PERIODO de días (T5.9), donde la comida sola no basta para saber a qué día corresponde. */
export type MealMark = {
  readonly mealId: string;
  /** El día del dispositivo (`YYYY-MM-DD`). */
  readonly localDate: string;
  readonly status: CompletionStatus;
};

/** Lo marcado de esa comida, o `undefined` si no hay marca (la base solo guarda una por comida y día). */
export function completionOf(
  completions: readonly MealCompletion[],
  mealId: string,
): MealCompletion | undefined {
  return completions.find((completion) => completion.mealId === mealId);
}

/** Si la comida está hecha. Una omitida (`skipped`) no cuenta como hecha. */
export function isMealDone(completions: readonly MealCompletion[], mealId: string): boolean {
  return completionOf(completions, mealId)?.status === 'done';
}

/**
 * La lista con la marca de UNA comida puesta: sustituye la que había (en su sitio) o la añade al final. Las demás no se tocan,
 * que es lo que permite deshacer solo una comida cuando falla su escritura sin pisar lo que se marcó mientras tanto.
 */
export function withCompletion(
  completions: readonly MealCompletion[],
  completion: MealCompletion,
): readonly MealCompletion[] {
  return completionOf(completions, completion.mealId) === undefined
    ? [...completions, completion]
    : completions.map((current) => (current.mealId === completion.mealId ? completion : current));
}

/** La lista sin la marca de esa comida (desmarcarla). */
/** Las marcas de un periodo con la de esa comida y día puesta (sustituye la que hubiera, o se añade). */
export function withMark(marks: readonly MealMark[], mark: MealMark): readonly MealMark[] {
  return [...marks.filter((m) => m.mealId !== mark.mealId || m.localDate !== mark.localDate), mark];
}

/** Las marcas de un periodo sin la de esa comida y día. */
export function withoutMark(
  marks: readonly MealMark[],
  mealId: string,
  localDate: string,
): readonly MealMark[] {
  return marks.filter((m) => m.mealId !== mealId || m.localDate !== localDate);
}

export function withoutCompletion(
  completions: readonly MealCompletion[],
  mealId: string,
): readonly MealCompletion[] {
  return completions.filter((completion) => completion.mealId !== mealId);
}
