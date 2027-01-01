import {
  awaitsReview,
  checkinGlance,
  sortAnswers,
  sortInbox,
  sortRecords,
  type ReceivedAnswer,
} from '../records';

const item = (id: string, dueOn: string, submittedAt: string) => ({ id, dueOn, submittedAt });

describe('awaitsReview', () => {
  it('solo un check-in enviado espera a que lo revisen', () => {
    expect(awaitsReview({ status: 'submitted' })).toBe(true);
    expect(awaitsReview({ status: 'reviewed' })).toBe(false);
  });
});

describe('sortInbox', () => {
  it('pone primero el que lleva más tiempo esperando (enviado antes)', () => {
    const sorted = sortInbox([
      item('b', '2026-12-14', '2026-12-15T10:00:00+00:00'),
      item('a', '2026-12-07', '2026-12-08T10:00:00+00:00'),
      item('c', '2026-12-14', '2026-12-14T23:59:59+00:00'),
    ]);
    expect(sorted.map((entry) => entry.id)).toEqual(['a', 'c', 'b']);
  });

  it('compara instantes, no textos: la misma hora con otro desfase no engaña', () => {
    // 10:00 en +02:00 es 08:00 UTC, antes que las 09:00 UTC aunque el texto «10:00» sea mayor.
    const sorted = sortInbox([
      item('late', '2026-12-14', '2026-12-14T09:00:00+00:00'),
      item('early', '2026-12-14', '2026-12-14T10:00:00+02:00'),
    ]);
    expect(sorted.map((entry) => entry.id)).toEqual(['early', 'late']);
  });

  it('a igual envío, el día más antiguo primero y, al final, el id', () => {
    const sent = '2026-12-15T10:00:00+00:00';
    const sorted = sortInbox([
      item('z', '2026-12-14', sent),
      item('y', '2026-12-07', sent),
      item('x', '2026-12-14', sent),
    ]);
    expect(sorted.map((entry) => entry.id)).toEqual(['y', 'x', 'z']);
  });

  it('no cambia la lista que recibe y un instante que no es fecha va el primero', () => {
    const input = [
      item('a-ok', '2026-12-14', '2026-12-15T10:00:00+00:00'),
      item('z-bad', '2026-12-14', 'no es una fecha'),
    ];
    const copy = [...input];
    // El id desempataría al revés: si la fecha mala no contara como la más antigua, saldría «a-ok» primero.
    expect(sortInbox(input).map((entry) => entry.id)).toEqual(['z-bad', 'a-ok']);
    expect(input).toEqual(copy);
  });

  it('devuelve una lista vacía con una lista vacía', () => {
    expect(sortInbox([])).toEqual([]);
  });
});

describe('sortRecords', () => {
  it('pone primero el día más reciente', () => {
    const sorted = sortRecords([
      item('a', '2026-11-30', '2026-12-01T10:00:00+00:00'),
      item('b', '2026-12-14', '2026-12-14T10:00:00+00:00'),
      item('c', '2026-12-07', '2026-12-07T10:00:00+00:00'),
    ]);
    expect(sorted.map((entry) => entry.id)).toEqual(['b', 'c', 'a']);
  });

  it('a igual día, el enviado después primero y, al final, el id mayor', () => {
    const sorted = sortRecords([
      item('a', '2026-12-14', '2026-12-14T09:00:00+00:00'),
      item('b', '2026-12-14', '2026-12-14T12:00:00+00:00'),
      item('c', '2026-12-14', '2026-12-14T12:00:00+00:00'),
    ]);
    expect(sorted.map((entry) => entry.id)).toEqual(['c', 'b', 'a']);
  });

  it('no cambia la lista que recibe', () => {
    const input = [
      item('a', '2026-11-30', '2026-12-01T10:00:00+00:00'),
      item('b', '2026-12-14', '2026-12-14T10:00:00+00:00'),
    ];
    const copy = [...input];
    sortRecords(input);
    expect(input).toEqual(copy);
  });
});

describe('sortAnswers', () => {
  const answer = (questionId: string, label: string): ReceivedAnswer => ({
    questionId,
    label,
    answer: { type: 'text', value: 'x' },
  });

  it('sigue el orden de las preguntas en su cuestionario', () => {
    const positions = new Map([
      ['q-1', 0],
      ['q-2', 1],
      ['q-3', 2],
    ]);
    const sorted = sortAnswers(
      [answer('q-3', 'C'), answer('q-1', 'A'), answer('q-2', 'B')],
      positions,
    );
    expect(sorted.map((entry) => entry.questionId)).toEqual(['q-1', 'q-2', 'q-3']);
  });

  it('las de una pregunta sin posición conocida van al final, por texto y luego por id', () => {
    const positions = new Map([['q-2', 5]]);
    const sorted = sortAnswers(
      [
        answer('q-9', 'Zeta'),
        answer('q-2', 'Con posición'),
        answer('q-8', 'Alfa'),
        answer('q-7', 'Alfa'),
      ],
      positions,
    );
    expect(sorted.map((entry) => entry.questionId)).toEqual(['q-2', 'q-7', 'q-8', 'q-9']);
  });

  it('con dos desconocidas a la vez no se rompe el orden (Infinity menos Infinity)', () => {
    const sorted = sortAnswers([answer('b', 'B'), answer('a', 'A')], new Map());
    expect(sorted.map((entry) => entry.questionId)).toEqual(['a', 'b']);
  });

  it('a igual posición decide el texto (las dos preguntas comparten el sitio)', () => {
    const positions = new Map([
      ['q-1', 1],
      ['q-2', 1],
    ]);
    const sorted = sortAnswers([answer('q-1', 'Beta'), answer('q-2', 'Alfa')], positions);
    expect(sorted.map((entry) => entry.questionId)).toEqual(['q-2', 'q-1']);
  });

  it('no cambia la lista que recibe', () => {
    const input = [answer('q-2', 'B'), answer('q-1', 'A')];
    const copy = [...input];
    sortAnswers(
      input,
      new Map([
        ['q-1', 0],
        ['q-2', 1],
      ]),
    );
    expect(input).toEqual(copy);
  });
});

describe('checkinGlance', () => {
  const answer = (questionId: string, value: ReceivedAnswer['answer']): ReceivedAnswer => ({
    questionId,
    label: questionId,
    answer: value,
  });

  it('se queda con las tres primeras cifras, en el orden del cuestionario, y lo primero que escribió', () => {
    const glance = checkinGlance([
      answer('si', { type: 'yes_no', value: true }),
      answer('a', { type: 'scale', value: 7 }),
      answer('vacio', { type: 'text', value: '  ' }),
      answer('b', { type: 'number', value: 8000 }),
      answer('uno', { type: 'text', value: 'Bien' }),
      answer('c', { type: 'scale', value: 0 }),
      answer('dos', { type: 'text', value: 'Mal' }),
      answer('d', { type: 'scale', value: 9 }),
    ]);
    expect(glance.figures.map((item) => item.questionId)).toEqual(['a', 'b', 'c']);
    expect(glance.quote).toBe('Bien');
  });

  it('sin cifras ni texto no hay nada que resumir', () => {
    expect(checkinGlance([answer('si', { type: 'yes_no', value: false })])).toEqual({
      figures: [],
      quote: null,
    });
  });
});
