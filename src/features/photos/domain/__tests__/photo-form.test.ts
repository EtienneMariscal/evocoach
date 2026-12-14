import {
  isPhotoFormErrorCode,
  PHOTO_FORM_ERROR_CODES,
  photoFormSchema,
  toPhotoDetails,
} from '../photo-form';

const TODAY = '2026-12-09';

const issues = (pose: 'front' | 'side' | 'back' | null, date: string): [string, string][] => {
  const result = photoFormSchema(TODAY).safeParse({ pose, date });
  return result.success
    ? []
    : result.error.issues.map((issue) => [String(issue.path[0]), issue.message]);
};

describe('photoFormSchema', () => {
  it('acepta cada postura con un día de hoy o anterior', () => {
    expect(issues('front', '09/12/2026')).toEqual([]);
    expect(issues('side', '01/01/2000')).toEqual([]);
    expect(issues('back', '8-12-2026')).toEqual([]);
  });

  it('la postura se elige: sin ella pide elegirla', () => {
    expect(issues(null, '09/12/2026')).toEqual([['pose', 'poseRequired']]);
  });

  it('una postura que no es una de las tres no pasa', () => {
    const result = photoFormSchema(TODAY).safeParse({ pose: 'top', date: '09/12/2026' });

    expect(result.success).toBe(false);
  });

  it('el día tiene que existir, ser del 2000 en adelante y no ser posterior a hoy', () => {
    expect(issues('front', '31/02/2026')).toEqual([['date', 'dateInvalid']]);
    expect(issues('front', 'ayer')).toEqual([['date', 'dateInvalid']]);
    expect(issues('front', '')).toEqual([['date', 'dateInvalid']]);
    expect(issues('front', '31/12/1999')).toEqual([['date', 'dateRange']]);
    expect(issues('front', '10/12/2026')).toEqual([['date', 'dateFuture']]);
  });

  it('cuenta los dos fallos a la vez', () => {
    expect(issues(null, '10/12/2026')).toEqual([
      ['pose', 'poseRequired'],
      ['date', 'dateFuture'],
    ]);
  });
});

describe('toPhotoDetails', () => {
  it('da la postura y el día como `YYYY-MM-DD`', () => {
    expect(toPhotoDetails({ pose: 'side', date: '9/12/2026' }, TODAY)).toEqual({
      pose: 'side',
      localDate: '2026-12-09',
    });
  });

  it('da `null` si no pasa la validación', () => {
    expect(toPhotoDetails({ pose: null, date: '09/12/2026' }, TODAY)).toBeNull();
    expect(toPhotoDetails({ pose: 'front', date: '10/12/2026' }, TODAY)).toBeNull();
    expect(toPhotoDetails({ pose: 'front', date: 'nada' }, TODAY)).toBeNull();
  });
});

describe('isPhotoFormErrorCode', () => {
  it('reconoce los códigos del formulario y nada más', () => {
    for (const code of PHOTO_FORM_ERROR_CODES) {
      expect(isPhotoFormErrorCode(code)).toBe(true);
    }
    expect(isPhotoFormErrorCode('valueInvalid')).toBe(false);
    expect(isPhotoFormErrorCode(undefined)).toBe(false);
  });
});
