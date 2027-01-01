import { elapsedSeconds, formatElapsed } from '../elapsed';

const START = '2026-12-09T10:00:00.000Z';
const at = (seconds: number) => Date.parse(START) + seconds * 1000;

describe('elapsedSeconds', () => {
  it.each([
    [0, 0],
    [59.9, 59],
    [-30, 0],
    [24 * 3600, 86_400],
    [48 * 3600, 86_400],
  ])('a los %d s lleva %d', (passed, expected) => {
    expect(elapsedSeconds(START, at(passed))).toBe(expected);
  });

  it('sin una hora de inicio válida no hay tiempo', () => {
    expect(elapsedSeconds(null, at(0))).toBeNull();
    expect(elapsedSeconds('ayer', at(0))).toBeNull();
  });
});

describe('formatElapsed', () => {
  it.each([
    [0, '0:00'],
    [1934, '32:14'],
    [3599, '59:59'],
    [3600, '1:00:00'],
    [3725, '1:02:05'],
    [86_400, '24:00:00'],
  ])('%d s son %s', (seconds, expected) => {
    expect(formatElapsed(seconds)).toBe(expected);
  });
});
