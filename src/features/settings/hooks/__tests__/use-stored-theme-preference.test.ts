import { renderHook, waitFor } from '@testing-library/react-native';

import { settingsRepository } from '../../data/settings-repository';
import { saveThemePreference, useStoredThemePreference } from '../use-stored-theme-preference';

jest.mock('../../data/settings-repository', () => ({
  settingsRepository: { readTheme: jest.fn(), writeTheme: jest.fn() },
}));

const repo = jest.mocked(settingsRepository);

beforeEach(() => {
  repo.readTheme.mockReset();
  repo.writeTheme.mockReset().mockResolvedValue(undefined);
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
