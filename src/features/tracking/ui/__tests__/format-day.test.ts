import '@/core/i18n';
import { formatLongDate } from '@/core/utils/format-date';

import { formatDay } from '../format-day';

describe('formatDay', () => {
  it('escribe el día como se lee en voz alta, sin que la zona horaria lo mueva', () => {
    expect(formatDay('2026-12-08')).toBe(formatLongDate(new Date(2026, 11, 8, 12)));
    expect(formatDay('2026-12-08')).toBe('8 de diciembre de 2026');
    expect(formatDay('2027-01-01')).toBe('1 de enero de 2027');
  });

  it('un texto que no es un día que exista se deja tal cual', () => {
    expect(formatDay('2026-02-31')).toBe('2026-02-31');
    expect(formatDay('ayer')).toBe('ayer');
    expect(formatDay('')).toBe('');
  });
});
