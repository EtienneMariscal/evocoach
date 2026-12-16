import type { ResolverOptions } from 'react-hook-form';

import type { CheckinQuestion } from '../../domain/question';
import { checkinResolver, type CheckinFormValues } from '../checkin-resolver';

const base = { templateId: 't', help: null, config: {} } as const;
const energy: CheckinQuestion = {
  ...base,
  id: 'q-energy',
  position: 0,
  type: 'scale',
  label: 'Energía',
  required: true,
};
const weight: CheckinQuestion = {
  ...base,
  id: 'q-weight',
  position: 1,
  type: 'number',
  label: 'Peso',
  required: false,
  config: { min: 30, max: 200 },
};
const note: CheckinQuestion = {
  ...base,
  id: 'q-note',
  position: 2,
  type: 'text',
  label: 'Nota',
  required: true,
};

const options = {} as ResolverOptions<CheckinFormValues>;
const run = async (values: CheckinFormValues) =>
  checkinResolver([energy, weight, note])(values, undefined, options);

describe('checkinResolver', () => {
  it('con todo bien devuelve los mismos valores y ningún error', async () => {
    const values: CheckinFormValues = {
      answers: { 'q-energy': 7, 'q-weight': '72,5', 'q-note': 'Bien' },
    };
    expect(await run(values)).toEqual({ values, errors: {} });
  });

  it('deja el código de cada pregunta con error en answers.<id>', async () => {
    const result = await run({ answers: { 'q-energy': null, 'q-weight': '20', 'q-note': 'Bien' } });
    expect(result.values).toEqual({});
    expect(result.errors).toEqual({
      answers: {
        'q-energy': { type: 'validate', message: 'required' },
        'q-weight': { type: 'validate', message: 'numberTooLow' },
      },
    });
  });

  it('una pregunta que el formulario aún no registró cuenta como sin responder', async () => {
    const result = await run({ answers: {} });
    expect(result.errors).toEqual({
      answers: {
        'q-energy': { type: 'validate', message: 'required' },
        'q-note': { type: 'validate', message: 'required' },
      },
    });
  });

  it('sin preguntas no hay nada que corregir', async () => {
    const values: CheckinFormValues = { answers: {} };
    expect(await checkinResolver([])(values, undefined, options)).toEqual({ values, errors: {} });
  });
});
