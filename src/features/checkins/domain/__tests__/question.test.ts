import {
  moveQuestionId,
  sortQuestions,
  sortTemplates,
  type CheckinQuestion,
  type CheckinTemplateSummary,
} from '../question';

function question(id: string, position: number): CheckinQuestion {
  return {
    id,
    templateId: 't-1',
    position,
    type: 'yes_no',
    label: id,
    help: null,
    required: false,
    config: {},
  };
}

function template(id: string, name: string, createdAt: string): CheckinTemplateSummary {
  return { id, name, questionCount: 0, createdAt };
}

describe('sortQuestions', () => {
  it('ordena por posición, aunque haya huecos', () => {
    const sorted = sortQuestions([question('c', 5), question('a', 0), question('b', 1)]);

    expect(sorted.map((item) => item.id)).toEqual(['a', 'b', 'c']);
  });

  it('con la misma posición (no es única) desempata por id, venga como venga la lectura', () => {
    const one = sortQuestions([question('z', 1), question('m', 1), question('a', 1)]);
    const other = sortQuestions([question('a', 1), question('z', 1), question('m', 1)]);

    expect(one.map((item) => item.id)).toEqual(['a', 'm', 'z']);
    expect(other.map((item) => item.id)).toEqual(['a', 'm', 'z']);
  });

  it('no cambia la lista de entrada', () => {
    const input = [question('b', 1), question('a', 0)];

    sortQuestions(input);

    expect(input.map((item) => item.id)).toEqual(['b', 'a']);
  });

  it('una lista vacía sigue vacía', () => {
    expect(sortQuestions([])).toEqual([]);
  });
});

describe('sortTemplates', () => {
  it('ordena por nombre sin distinguir tildes ni mayúsculas', () => {
    const sorted = sortTemplates([
      template('1', 'semanal', '2026-12-01T00:00:00Z'),
      template('2', 'Álvaro', '2026-12-01T00:00:00Z'),
      template('3', 'Bienestar', '2026-12-01T00:00:00Z'),
      template('4', 'alimentación', '2026-12-01T00:00:00Z'),
    ]);

    expect(sorted.map((item) => item.id)).toEqual(['4', '2', '3', '1']);
  });

  it('con el mismo nombre, la más reciente primero', () => {
    const sorted = sortTemplates([
      template('viejo', 'Semanal', '2026-11-01T00:00:00Z'),
      template('nuevo', 'Semanal', '2026-12-01T00:00:00Z'),
    ]);

    expect(sorted.map((item) => item.id)).toEqual(['nuevo', 'viejo']);
  });

  it('un nombre que solo se distingue por mayúsculas se trata como el mismo: manda la fecha', () => {
    // Si las mayúsculas contaran, «semanal» iría antes que «Semanal» y la vieja saldría primero.
    const sorted = sortTemplates([
      template('viejo', 'semanal', '2026-11-01T00:00:00Z'),
      template('nuevo', 'Semanal', '2026-12-01T00:00:00Z'),
    ]);

    expect(sorted.map((item) => item.id)).toEqual(['nuevo', 'viejo']);
  });

  it('un nombre que solo se distingue por la tilde se trata como el mismo: manda la fecha', () => {
    // Si la tilde contara, «Revision» iría antes que «Revisión» y la vieja saldría primero.
    const sorted = sortTemplates([
      template('viejo', 'Revision', '2026-11-01T00:00:00Z'),
      template('nuevo', 'Revisión', '2026-12-01T00:00:00Z'),
    ]);

    expect(sorted.map((item) => item.id)).toEqual(['nuevo', 'viejo']);
  });

  it('no cambia la lista de entrada', () => {
    const input = [
      template('b', 'B', '2026-12-01T00:00:00Z'),
      template('a', 'A', '2026-12-01T00:00:00Z'),
    ];

    sortTemplates(input);

    expect(input.map((item) => item.id)).toEqual(['b', 'a']);
  });
});

describe('moveQuestionId', () => {
  const ids = ['a', 'b', 'c'];

  it('sube una posición intercambiando con el de arriba', () => {
    expect(moveQuestionId(ids, 'b', 'up')).toEqual(['b', 'a', 'c']);
    expect(moveQuestionId(ids, 'c', 'up')).toEqual(['a', 'c', 'b']);
  });

  it('baja una posición intercambiando con el de abajo', () => {
    expect(moveQuestionId(ids, 'b', 'down')).toEqual(['a', 'c', 'b']);
    expect(moveQuestionId(ids, 'a', 'down')).toEqual(['b', 'a', 'c']);
  });

  it('en los extremos no hay a dónde ir', () => {
    expect(moveQuestionId(ids, 'a', 'up')).toBeNull();
    expect(moveQuestionId(ids, 'c', 'down')).toBeNull();
  });

  it('un id que no está, o una lista de uno, no se mueve', () => {
    expect(moveQuestionId(ids, 'z', 'up')).toBeNull();
    expect(moveQuestionId(ids, 'z', 'down')).toBeNull();
    expect(moveQuestionId(['solo'], 'solo', 'up')).toBeNull();
    expect(moveQuestionId(['solo'], 'solo', 'down')).toBeNull();
  });

  it('devuelve una lista nueva y no toca la de entrada', () => {
    const input = ['a', 'b', 'c'];

    const moved = moveQuestionId(input, 'b', 'up');

    expect(moved).not.toBe(input);
    expect(input).toEqual(['a', 'b', 'c']);
  });
});
