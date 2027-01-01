import { firstName } from '../greeting';

describe('firstName', () => {
  it.each([
    ['Lucía Martín Ruiz', 'Lucía'],
    ['  Ana\tPérez ', 'Ana'],
    ['Lucía', 'Lucía'],
    ['', null],
    ['   ', null],
    [null, null],
    [undefined, null],
  ])('%p → %p', (fullName, expected) => {
    expect(firstName(fullName)).toBe(expected);
  });
});
