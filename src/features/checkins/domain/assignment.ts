/**
 * Los días de la semana de un check-in: ISO, 1 = lunes … 7 = domingo (`client_links.checkin_weekday`, migración 009). Es el día en que
 * el cliente recibe el check-in de cada semana.
 */
export const CHECKIN_WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
export type CheckinWeekday = (typeof CHECKIN_WEEKDAYS)[number];

export function isCheckinWeekday(value: unknown): value is CheckinWeekday {
  return CHECKIN_WEEKDAYS.some((day) => day === value);
}

/** El cuestionario que un cliente tiene asignado y el día de la semana en que le llega (siempre van juntos). */
export type CheckinAssignment = {
  readonly templateId: string;
  readonly templateName: string;
  readonly weekday: CheckinWeekday;
};

/** Lo que se envía al asignar: una plantilla y un día. */
export type AssignmentInput = {
  readonly templateId: string;
  readonly weekday: CheckinWeekday;
};

/** Lo que hay elegido en la pantalla: cualquiera de las dos cosas puede faltar todavía. */
export type AssignmentChoice = {
  readonly templateId: string | null;
  readonly weekday: CheckinWeekday | null;
};

/** La elección con la que abre la pantalla: la asignación de ahora, o nada si el cliente no tiene ninguna. */
export function initialChoice(current: CheckinAssignment | null): AssignmentChoice {
  return current === null
    ? { templateId: null, weekday: null }
    : { templateId: current.templateId, weekday: current.weekday };
}

/** Qué se puede hacer con lo elegido: falta algo, no cambia nada respecto a lo asignado, o se puede guardar. */
export type AssignmentCheck =
  | { readonly state: 'incomplete' }
  | { readonly state: 'unchanged' }
  | { readonly state: 'ready'; readonly input: AssignmentInput };

/**
 * Evalúa la elección. `availableTemplateIds` son los cuestionarios vigentes que se ofrecen: uno elegido que ya no está (archivado
 * desde otro dispositivo mientras tanto) cuenta como NO elegido, para no enviar algo que el servidor rechazaría con `conflict`.
 */
export function checkAssignment(
  choice: AssignmentChoice,
  current: CheckinAssignment | null,
  availableTemplateIds: readonly string[],
): AssignmentCheck {
  const { templateId, weekday } = choice;
  if (templateId === null || weekday === null || !availableTemplateIds.includes(templateId)) {
    return { state: 'incomplete' };
  }
  if (current !== null && current.templateId === templateId && current.weekday === weekday) {
    return { state: 'unchanged' };
  }
  return { state: 'ready', input: { templateId, weekday } };
}
