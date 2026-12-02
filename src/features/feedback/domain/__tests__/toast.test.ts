import { TOAST_DURATION_MS, toastDuration, type Toast } from '../toast';

const toast = (extra: Partial<Toast> = {}): Toast => ({
  id: 1,
  messageKey: 'errors:network',
  ...extra,
});

describe('toastDuration', () => {
  it('un aviso sin acción desaparece solo, tras un tiempo largo', () => {
    expect(toastDuration(toast())).toBe(TOAST_DURATION_MS);
    expect(TOAST_DURATION_MS).toBeGreaterThanOrEqual(6000);
  });

  it('un aviso con acción se queda hasta que se cierra', () => {
    expect(toastDuration(toast({ onRetry: () => undefined }))).toBeNull();
  });
});
