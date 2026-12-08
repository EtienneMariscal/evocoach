import { rowsToCounts } from '../outbox-row';

describe('rowsToCounts', () => {
  it('pone cada cuenta en su estado y 0 en los que faltan', () => {
    expect(
      rowsToCounts([
        { status: 'pending', n: 3 },
        { status: 'failed', n: 1 },
      ]),
    ).toEqual({
      pending: 3,
      sending: 0,
      failed: 1,
    });
  });

  it('ignora lo que no tiene la forma esperada', () => {
    expect(
      rowsToCounts([
        { status: 'hecha', n: 4 },
        { status: 'pending', n: -1 },
        { status: 'pending', n: 'dos' },
        { status: 'sending' },
        null,
        'texto',
      ]),
    ).toEqual({ pending: 0, sending: 0, failed: 0 });
  });
});
