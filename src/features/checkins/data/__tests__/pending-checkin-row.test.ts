import snapshotSample from '@contracts/__tests__/fixtures/client-snapshot.json';
import { clientSnapshotSchema } from '@contracts/sync';

import { AppError } from '@/core/errors';

import {
  CHECKIN_COLUMNS,
  pendingCheckinFromSnapshot,
  toPendingCheckin,
} from '../pending-checkin-row';

const CHECKIN = { id: 'c-1', due_on: '2026-12-14', template_id: 't-1' };

const question = (id: string, position: number, extra: Record<string, unknown> = {}) => ({
  id,
  template_id: 't-1',
  position,
  type: 'scale',
  label: `Pregunta ${id}`,
  help: null,
  required: false,
  config: {},
  ...extra,
});

const codeOf = (work: () => unknown): unknown => {
  try {
    work();
  } catch (error) {
    return error instanceof AppError ? error.code : error;
  }
  return null;
};

describe('toPendingCheckin', () => {
  it('une el check-in con sus preguntas por posición', () => {
    const pending = toPendingCheckin(CHECKIN, [question('b', 2), question('a', 1)]);
    expect(pending.id).toBe('c-1');
    expect(pending.dueOn).toBe('2026-12-14');
    expect(pending.templateId).toBe('t-1');
    expect(pending.questions.map((item) => item.id)).toEqual(['a', 'b']);
  });

  it('con la misma posición, desempata por id (el orden no depende de la lectura)', () => {
    const pending = toPendingCheckin(CHECKIN, [question('z', 1), question('m', 1)]);
    expect(pending.questions.map((item) => item.id)).toEqual(['m', 'z']);
  });

  it('un cuestionario sin preguntas vigentes da una lista vacía', () => {
    expect(toPendingCheckin(CHECKIN, []).questions).toEqual([]);
  });

  it('lee la configuración de cada tipo y descarta lo que no conoce', () => {
    const pending = toPendingCheckin(CHECKIN, [
      question('n', 0, {
        type: 'number',
        config: { min: 30, max: 200, step: 0.5, unit: 'kg', extra: true },
      }),
      question('c', 1, { type: 'single_choice', config: { options: ['A', 'B'] } }),
      question('t', 2, {
        type: 'text',
        config: { max_length: 50 },
        help: 'Cuéntanos',
        required: true,
      }),
    ]);
    expect(pending.questions.map((item) => item.config)).toEqual([
      { min: 30, max: 200, step: 0.5, unit: 'kg' },
      { options: ['A', 'B'] },
      { max_length: 50 },
    ]);
    expect(pending.questions[2]).toMatchObject({ help: 'Cuéntanos', required: true });
  });

  it.each([
    ['un check-in sin id', { ...CHECKIN, id: undefined }, [question('a', 0)]],
    ['un día que no es un día', { ...CHECKIN, due_on: '14/12/2026' }, [question('a', 0)]],
    ['una plantilla que no es texto', { ...CHECKIN, template_id: 7 }, [question('a', 0)]],
    ['una pregunta de un tipo que no existe', CHECKIN, [question('a', 0, { type: 'rating' })]],
    ['una pregunta sin etiqueta', CHECKIN, [question('a', 0, { label: undefined })]],
    ['unas preguntas que no son una lista', CHECKIN, { id: 'a' }],
  ])('lanza `unknown` con %s', (_name, checkin, questions) => {
    expect(codeOf(() => toPendingCheckin(checkin, questions))).toBe('unknown');
  });
});

describe('CHECKIN_COLUMNS', () => {
  it('son las que lee la app, sin el estado ni el profesional', () => {
    expect(CHECKIN_COLUMNS).toBe('id, due_on, template_id');
  });
});

describe('pendingCheckinFromSnapshot', () => {
  const snapshot = clientSnapshotSchema.parse(snapshotSample);

  it('sin check-in pendiente, `null`', () => {
    expect(pendingCheckinFromSnapshot(null)).toBeNull();
  });

  it('el del snapshot, con la plantilla del check-in en cada pregunta', () => {
    const pending = pendingCheckinFromSnapshot(snapshot.checkin);
    expect(pending).not.toBeNull();
    expect(pending?.id).toBe(snapshot.checkin?.id);
    expect(pending?.dueOn).toBe('2026-12-09');
    expect(pending?.templateId).toBe(snapshot.checkin?.template_id);
    expect(pending?.questions.map((item) => item.type)).toEqual([
      'scale',
      'number',
      'yes_no',
      'single_choice',
      'multi_choice',
      'text',
    ]);
    expect(pending?.questions.every((item) => item.templateId === pending.templateId)).toBe(true);
    expect(pending?.questions[1]?.config).toEqual({ min: 30, max: 200, unit: 'kg' });
    expect(pending?.questions[0]).toMatchObject({ label: 'Energía', required: true });
  });

  it('una pregunta con una configuración que no se entiende lanza `unknown`', () => {
    const broken = clientSnapshotSchema.parse({
      ...snapshotSample,
      checkin: {
        ...snapshotSample.checkin,
        questions: [{ ...snapshotSample.checkin.questions[1], config: { min: 'treinta' } }],
      },
    });
    expect(codeOf(() => pendingCheckinFromSnapshot(broken.checkin))).toBe('unknown');
  });
});
