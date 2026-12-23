import { localTimeFromDb, parseLocalTime } from '../local-time';

describe('parseLocalTime', () => {
  it.each([
    ['22:00', '22:00'],
    ['22.00', '22:00'],
    ['22,30', '22:30'],
    ['2200', '22:00'],
    ['730', '07:30'],
    ['7:05', '07:05'],
    ['7', '07:00'],
    ['22', '22:00'],
    ['0', '00:00'],
    ['00:00', '00:00'],
    ['23:59', '23:59'],
    ['  8:15 ', '08:15'],
  ])('lee «%s» como %s', (text, expected) => {
    expect(parseLocalTime(text)).toBe(expected);
  });

  it.each([
    '',
    ' ',
    '24:00',
    '24',
    '23:60',
    '2360',
    '7:5',
    '22:',
    ':30',
    '22:000',
    '12345',
    '22 00',
    '-7',
    '7h',
    'diez',
    '10:00 pm',
    '1٢',
  ])('rechaza «%s»', (text) => {
    expect(parseLocalTime(text)).toBeNull();
  });
});

describe('localTimeFromDb', () => {
  it.each([
    ['22:00:00', '22:00'],
    ['07:30:15', '07:30'],
    ['00:00', '00:00'],
    ['23:59:59.999', '23:59'],
  ])('lee «%s» como %s', (value, expected) => {
    expect(localTimeFromDb(value)).toBe(expected);
  });

  it.each(['', '7:30:00', '24:00:00', '22:60:00', '22', '22:00:00+01', 'x22:00:00'])(
    'rechaza «%s»',
    (value) => {
      expect(localTimeFromDb(value)).toBeNull();
    },
  );
});
