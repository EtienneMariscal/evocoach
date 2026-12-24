import { AppError } from '@/core/errors';

import {
  detailRow,
  inboxRow,
  recordRow,
  toInboxItem,
  toReceivedAnswer,
  toRecord,
} from '../checkin-record-row';

const BASE = {
  id: 'c-1',
  client_id: 'cli-1',
  due_on: '2026-12-07',
  status: 'submitted',
  submitted_at: '2026-12-08T10:00:00+00:00',
  reviewed_at: null,
  professional_feedback: null,
};

const answer = (overrides: Record<string, unknown>) => ({
  question_id: 'q-1',
  question_label: 'Pregunta',
  question_type: 'text',
  value_number: null,
  value_text: null,
  value_json: null,
  ...overrides,
});

const parseAnswer = (overrides: Record<string, unknown>) => {
  const row = detailRow.parse({
    ...BASE,
    profiles: null,
    template_id: 't-1',
    checkin_answers: [answer(overrides)],
  }).checkin_answers[0];
  if (row === undefined) {
    throw new Error('sin respuesta');
  }
  return toReceivedAnswer(row);
};

const codeOf = (work: () => unknown): unknown => {
  try {
    work();
  } catch (error) {
    return error instanceof AppError ? error.code : error;
  }
  return null;
};

describe('recordRow y toRecord', () => {
  it('un check-in enviado se lee con sus campos', () => {
    expect(toRecord(recordRow.parse(BASE))).toEqual({
      id: 'c-1',
      clientId: 'cli-1',
      dueOn: '2026-12-07',
      status: 'submitted',
      submittedAt: '2026-12-08T10:00:00+00:00',
      reviewedAt: null,
      feedback: null,
    });
  });

  it('uno revisado trae la hora y el comentario', () => {
    const record = toRecord(
      recordRow.parse({
        ...BASE,
        status: 'reviewed',
        reviewed_at: '2026-12-09T08:00:00+00:00',
        professional_feedback: 'Bien',
      }),
    );
    expect(record).toMatchObject({
      status: 'reviewed',
      reviewedAt: '2026-12-09T08:00:00+00:00',
      feedback: 'Bien',
    });
  });

  it('un pendiente no es de estas listas', () => {
    expect(recordRow.safeParse({ ...BASE, status: 'pending' }).success).toBe(false);
  });

  it('un día que no es YYYY-MM-DD, un envío nulo o campos de menos no valen', () => {
    expect(recordRow.safeParse({ ...BASE, due_on: '07/12/2026' }).success).toBe(false);
    expect(recordRow.safeParse({ ...BASE, submitted_at: null }).success).toBe(false);
    expect(recordRow.safeParse({ ...BASE, client_id: undefined }).success).toBe(false);
  });
});

describe('inboxRow y toInboxItem', () => {
  it('lleva el nombre del cliente', () => {
    const item = toInboxItem(inboxRow.parse({ ...BASE, profiles: { full_name: 'Eva Pérez' } }));
    expect(item.clientName).toBe('Eva Pérez');
  });

  it('un perfil sin nombre o que no se ve da null', () => {
    expect(
      toInboxItem(inboxRow.parse({ ...BASE, profiles: { full_name: null } })).clientName,
    ).toBeNull();
    expect(toInboxItem(inboxRow.parse({ ...BASE, profiles: null })).clientName).toBeNull();
  });

  it('exige que venga el perfil (aunque sea nulo)', () => {
    expect(inboxRow.safeParse(BASE).success).toBe(false);
  });
});

describe('toReceivedAnswer', () => {
  it('escala y número salen de value_number', () => {
    expect(parseAnswer({ question_type: 'scale', value_number: 7 }).answer).toEqual({
      type: 'scale',
      value: 7,
    });
    expect(parseAnswer({ question_type: 'number', value_number: 72.5 }).answer).toEqual({
      type: 'number',
      value: 72.5,
    });
  });

  it('un número lleva la unidad de su pregunta; los demás tipos, no', () => {
    const row = (type: string) =>
      detailRow.shape.checkin_answers.element.parse({
        question_id: 'q-1',
        question_label: 'Pasos',
        question_type: type,
        value_number: 8,
        value_text: null,
        value_json: null,
      });
    expect(toReceivedAnswer(row('number'), 'pasos').answer).toEqual({
      type: 'number',
      value: 8,
      unit: 'pasos',
    });
    expect(toReceivedAnswer(row('scale'), 'pasos').answer).toEqual({ type: 'scale', value: 8 });
  });

  it('un número 0 es una respuesta (no un hueco)', () => {
    expect(parseAnswer({ question_type: 'number', value_number: 0 }).answer).toEqual({
      type: 'number',
      value: 0,
    });
  });

  it('sí/no sale de value_json, también el no', () => {
    expect(parseAnswer({ question_type: 'yes_no', value_json: true }).answer).toEqual({
      type: 'yes_no',
      value: true,
    });
    expect(parseAnswer({ question_type: 'yes_no', value_json: false }).answer).toEqual({
      type: 'yes_no',
      value: false,
    });
  });

  it('opción única y texto salen de value_text', () => {
    expect(parseAnswer({ question_type: 'single_choice', value_text: 'Bien' }).answer).toEqual({
      type: 'single_choice',
      value: 'Bien',
    });
    expect(parseAnswer({ question_type: 'text', value_text: 'Hola' }).answer).toEqual({
      type: 'text',
      value: 'Hola',
    });
  });

  it('opción múltiple sale de la lista de value_json', () => {
    expect(parseAnswer({ question_type: 'multi_choice', value_json: ['A', 'C'] }).answer).toEqual({
      type: 'multi_choice',
      value: ['A', 'C'],
    });
  });

  it('lleva la pregunta tal como se contestó', () => {
    const result = parseAnswer({
      question_id: 'q-9',
      question_label: '¿Cómo dormiste?',
      value_text: 'x',
    });
    expect(result.questionId).toBe('q-9');
    expect(result.label).toBe('¿Cómo dormiste?');
  });

  it('un valor que no tiene la forma de su tipo lanza unknown, sin enseñar el contenido', () => {
    const wrong: Record<string, unknown>[] = [
      { question_type: 'scale', value_number: null, value_text: 'siete' },
      { question_type: 'number', value_number: null },
      { question_type: 'yes_no', value_json: 'sí' },
      { question_type: 'yes_no', value_json: null },
      { question_type: 'single_choice', value_text: null, value_number: 3 },
      { question_type: 'text', value_text: null, value_json: ['x'] },
      { question_type: 'multi_choice', value_json: 'A' },
      { question_type: 'multi_choice', value_json: ['A', 3] },
      { question_type: 'multi_choice', value_json: null },
    ];
    for (const overrides of wrong) {
      expect(codeOf(() => parseAnswer(overrides))).toBe('unknown');
    }
  });

  it('un tipo de pregunta que no existe no pasa el parseo', () => {
    expect(
      detailRow.safeParse({
        ...BASE,
        profiles: null,
        template_id: 't-1',
        checkin_answers: [answer({ question_type: 'rating', value_number: 3 })],
      }).success,
    ).toBe(false);
  });
});
