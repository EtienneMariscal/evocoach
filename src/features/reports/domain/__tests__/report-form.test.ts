import { Constants } from '@/core/supabase/database.types';

import {
  EMPTY_REPORT_FORM,
  REPORT_REASONS,
  reportFormSchema,
  toReport,
  type ReportFormValues,
} from '../report-form';

const PERSON = { clientId: 'cli-1', photoId: null };
const PHOTO = { clientId: 'cli-1', photoId: 'p-1' };
const invalid = (values: ReportFormValues, target = PERSON as typeof PERSON | typeof PHOTO) => {
  const result = reportFormSchema(target).safeParse(values);
  return result.success ? [] : result.error.issues.map(({ path }) => path.join('.'));
};

it('los motivos son los de la base', () => {
  expect([...REPORT_REASONS].sort()).toEqual([...Constants.public.Enums.report_reason].sort());
});

describe('reportFormSchema', () => {
  it('sin foto hacen falta el motivo y el texto', () => {
    expect(invalid(EMPTY_REPORT_FORM)).toEqual(['reason', 'details']);
    expect(invalid({ reason: 'other', details: ' \n ' })).toEqual(['details']);
    expect(invalid({ reason: 'other', details: 'El plan' })).toEqual([]);
  });

  it('con una foto basta el motivo', () => {
    expect(invalid(EMPTY_REPORT_FORM, PHOTO)).toEqual(['reason']);
    expect(invalid({ reason: 'minor', details: '' }, PHOTO)).toEqual([]);
  });
});

describe('toReport', () => {
  it('lleva a quién, el motivo y el texto sin los bordes', () => {
    expect(toReport({ reason: 'danger', details: ' No comas \n' }, PERSON)).toEqual({
      clientId: 'cli-1',
      photoId: null,
      reason: 'danger',
      details: 'No comas',
    });
  });

  it('un texto vacío no se manda, y sin motivo no hay denuncia', () => {
    expect(toReport({ reason: 'minor', details: ' ' }, PHOTO)?.details).toBeNull();
    expect(toReport({ reason: null, details: 'El plan' }, PERSON)).toBeNull();
  });
});
