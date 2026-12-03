import { act, renderHook, waitFor } from '@testing-library/react-native';

import { settingsRepository } from '../../data/settings-repository';
import {
  STORED_THEME_TIMEOUT_MS,
  saveThemePreference,
  useStoredThemePreference,
} from '../use-stored-theme-preference';

jest.mock('../../data/settings-repository', () => ({
  settingsRepository: { readTheme: jest.fn(), writeTheme: jest.fn() },
}));

const repo = jest.mocked(settingsRepository);

beforeEach(() => {
  repo.readTheme.mockReset();
  repo.writeTheme.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useStoredThemePreference', () => {
  it('mientras lee no está cargada y propone la de por defecto', async () => {
    repo.readTheme.mockReturnValue(new Promise(() => undefined));

    const { result } = await renderHook(() => useStoredThemePreference());

    expect(result.current).toEqual({ loaded: false, preference: 'system' });
  });

  it('al terminar devuelve la preferencia guardada', async () => {
    repo.readTheme.mockResolvedValue('dark');

    const { result } = await renderHook(() => useStoredThemePreference());

    await waitFor(() => {
      expect(result.current.loaded).toBe(true);
    });
    expect(result.current.preference).toBe('dark');
  });

  it('sin nada guardado (o con la lectura fallida) queda cargada con `system`', async () => {
    repo.readTheme.mockResolvedValue(null);

    const { result } = await renderHook(() => useStoredThemePreference());

    await waitFor(() => {
      expect(result.current.loaded).toBe(true);
    });
    expect(result.current.preference).toBe('system');
  });

  it('si el almacén no contesta, pasado el tope queda cargada con `system`', async () => {
    jest.useFakeTimers();
    repo.readTheme.mockReturnValue(new Promise(() => undefined));
    const { result } = await renderHook(() => useStoredThemePreference());
    expect(result.current.loaded).toBe(false);

    await act(async () => {
      jest.advanceTimersByTime(STORED_THEME_TIMEOUT_MS);
    });

    expect(result.current).toEqual({ loaded: true, preference: 'system' });
  });

  it('una respuesta que llega después del tope se ignora', async () => {
    jest.useFakeTimers();
    let answer: (value: 'dark') => void = () => undefined;
    repo.readTheme.mockReturnValue(
      new Promise<'dark'>((resolve) => {
        answer = resolve;
      }),
    );
    const { result } = await renderHook(() => useStoredThemePreference());
    await act(async () => {
      jest.advanceTimersByTime(STORED_THEME_TIMEOUT_MS);
    });

    await act(async () => {
      answer('dark');
    });

    expect(result.current).toEqual({ loaded: true, preference: 'system' });
  });

  it('si el almacén contesta a tiempo manda lo guardado, aunque luego pase el tope', async () => {
    jest.useFakeTimers();
    repo.readTheme.mockResolvedValue('light');

    const { result } = await renderHook(() => useStoredThemePreference());
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current).toEqual({ loaded: true, preference: 'light' });

    await act(async () => {
      jest.advanceTimersByTime(STORED_THEME_TIMEOUT_MS);
    });

    expect(result.current).toEqual({ loaded: true, preference: 'light' });
  });

  it('lee una sola vez', async () => {
    repo.readTheme.mockResolvedValue('light');

    const { result, rerender } = await renderHook(() => useStoredThemePreference());
    await waitFor(() => {
      expect(result.current.loaded).toBe(true);
    });
    await rerender({});

    expect(repo.readTheme).toHaveBeenCalledTimes(1);
  });
});

describe('saveThemePreference', () => {
  it('guarda la opción en el repositorio', () => {
    saveThemePreference('light');

    expect(repo.writeTheme).toHaveBeenCalledWith('light');
  });
});
