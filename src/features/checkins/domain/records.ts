/**
 * Los check-ins ENVIADOS que se leen (T7.10, ADR 0067): el profesional los recibe y los revisa; el cliente los ve en su historial con
 * el comentario de su profesional. TypeScript puro.
 *
 * Solo hay dos estados que se lean: `submitted` (enviado, sin revisar) y `reviewed` (revisado, con o sin comentario). El pendiente
 * (`pending`) no tiene respuestas: el cliente lo responde por su formulario (T7.9) y no sale en estas listas.
 */
export const RECORD_STATUSES = ['submitted', 'reviewed'] as const;
export type RecordStatus = (typeof RECORD_STATUSES)[number];

/** Una respuesta tal como la guardó el servidor, con el tipo de su pregunta (cada respuesta lleva copia del texto y del tipo). */
export type ReceivedAnswerValue =
  | { readonly type: 'scale'; readonly value: number }
  /** `unit`: la de su pregunta («pasos», «kg»), si tiene y se conoce. */
  | { readonly type: 'number'; readonly value: number; readonly unit?: string }
  | { readonly type: 'yes_no'; readonly value: boolean }
  | { readonly type: 'single_choice'; readonly value: string }
  | { readonly type: 'multi_choice'; readonly value: readonly string[] }
  | { readonly type: 'text'; readonly value: string };

export type ReceivedAnswer = {
  readonly questionId: string;
  /** El texto de la pregunta TAL COMO se contestó (aunque el profesional la haya editado o quitado después). */
  readonly label: string;
  readonly answer: ReceivedAnswerValue;
};

/** Un check-in enviado en una lista. */
export type CheckinRecord = {
  readonly id: string;
  readonly clientId: string;
  /** El día (del cliente) en que tocaba, `YYYY-MM-DD`. */
  readonly dueOn: string;
  readonly status: RecordStatus;
  /** ISO 8601: cuándo lo envió el cliente. */
  readonly submittedAt: string;
  /** ISO 8601: cuándo lo revisó el profesional (`null` mientras no esté revisado). */
  readonly reviewedAt: string | null;
  /** El comentario del profesional (`null`: sin revisar, o revisado sin comentario). */
  readonly feedback: string | null;
};

/** Un check-in enviado con el nombre del cliente (la bandeja del profesional). `clientName` es `null` si el cliente no tiene nombre. */
export type InboxItem = CheckinRecord & { readonly clientName: string | null };

/** Un check-in enviado con todas sus respuestas, en el orden del cuestionario. */
export type CheckinDetail = InboxItem & { readonly answers: readonly ReceivedAnswer[] };

/** Los que trae la bandeja del profesional: de sobra para la beta (el panel con paginación llega con T8.2). */
export const INBOX_LIMIT = 100;
/** Los que trae el historial de un cliente (más de un año de check-ins semanales). */
export const RECORDS_LIMIT = 60;

/** ¿Está a la espera de que el profesional lo revise? */
export function awaitsReview(record: Pick<CheckinRecord, 'status'>): boolean {
  return record.status === 'submitted';
}

/** Los milisegundos de un instante ISO; uno que no lo es cuenta como el más antiguo posible (no rompe el orden). */
function instant(value: string): number {
  const time = Date.parse(value);
  return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

type Sortable = Pick<CheckinRecord, 'id' | 'dueOn' | 'submittedAt'>;

/**
 * La bandeja: el que lleva MÁS tiempo esperando, primero (enviado antes). A igual envío, el día más antiguo y, por último, el id,
 * para que el orden sea siempre el mismo.
 */
export function sortInbox<T extends Sortable>(items: readonly T[]): readonly T[] {
  return [...items].sort(
    (a, b) =>
      instant(a.submittedAt) - instant(b.submittedAt) ||
      compareText(a.dueOn, b.dueOn) ||
      compareText(a.id, b.id),
  );
}

/** El historial de un cliente: el día más reciente, primero (a igual día, el enviado después y, por último, el id). */
export function sortRecords<T extends Sortable>(records: readonly T[]): readonly T[] {
  return [...records].sort(
    (a, b) =>
      compareText(b.dueOn, a.dueOn) ||
      instant(b.submittedAt) - instant(a.submittedAt) ||
      compareText(b.id, a.id),
  );
}

/**
 * Las respuestas en el orden en que se hicieron las preguntas (`position` de cada pregunta en su cuestionario). Las de una pregunta
 * de la que no se conoce la posición (el profesional se dio de baja y se borró su cuestionario) van al final, por texto.
 */
export function sortAnswers(
  answers: readonly ReceivedAnswer[],
  positions: ReadonlyMap<string, number>,
): readonly ReceivedAnswer[] {
  const rank = (answer: ReceivedAnswer): number =>
    positions.get(answer.questionId) ?? Number.POSITIVE_INFINITY;
  return [...answers].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    // `Infinity - Infinity` es NaN: se comparan por separado.
    if (ra !== rb) {
      return ra < rb ? -1 : 1;
    }
    return compareText(a.label, b.label) || compareText(a.questionId, b.questionId);
  });
}

/** Cuántas cifras de un check-in caben en el resumen de la ficha. */
export const GLANCE_FIGURES = 3;

export type CheckinGlance = {
  /** Las primeras respuestas que son una cifra (escalas y números), en el orden del cuestionario. */
  readonly figures: readonly ReceivedAnswer[];
  /** Lo primero que escribió el cliente, o `null` si no escribió nada. */
  readonly quote: string | null;
};

/** Lo que resume un check-in de un vistazo (ADR 0108). Las preguntas las pone cada profesional: no hay unas fijas de ánimo o de sueño. */
export function checkinGlance(answers: readonly ReceivedAnswer[]): CheckinGlance {
  const texts = answers.flatMap(({ answer }) => (answer.type === 'text' ? [answer.value] : []));
  return {
    figures: answers
      .filter(({ answer }) => answer.type === 'scale' || answer.type === 'number')
      .slice(0, GLANCE_FIGURES),
    quote: texts.find((text) => text.trim() !== '') ?? null,
  };
}
