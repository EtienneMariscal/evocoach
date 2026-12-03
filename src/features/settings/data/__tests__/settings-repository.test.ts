import { readDevicePreference, writeDevicePreference } from '@/core/storage/device-preferences';
import { addLogSink, resetLogSinks, type LogRecord } from '@/core/logging';

import { settingsRepository } from '../settings-repository';

jest.mock('@/core/storage/device-preferences', () => ({
  readDevicePreference: jest.fn(),
  writeDevicePreference: jest.fn(),
}));

const read = jest.mocked(readDevicePreference);
const write = jest.mocked(writeDevicePreference);
const records: LogRecord[] = [];

beforeEach(() => {
  read.mockReset();
  write.mockReset().mockResolvedValue(undefined);
  records.length = 0;
  resetLogSinks();
  addLogSink((record) => records.push(record));
});

afterEach(() => {
  resetLogSinks();
});

describe('settingsRepository.readTheme', () => {
  it.each(['system', 'light', 'dark'] as const)(
    'devuelve «%s» si es lo guardado',
    async (stored) => {
      read.mockResolvedValue(stored);

      await expect(settingsRepository.readTheme()).resolves.toBe(stored);
      expect(read).toHaveBeenCalledWith('theme');
    },
  );

  it('devuelve null si no hay nada guardado', async () => {
    read.mockResolvedValue(null);

    await expect(settingsRepository.readTheme()).resolves.toBeNull();
    expect(records).toHaveLength(0);
  });

  it('devuelve null con un valor que no es una opción (almacén corrupto o de otra versión)', async () => {
    read.mockResolvedValue('morado');

    await expect(settingsRepository.readTheme()).resolves.toBeNull();
  });

  it('si el almacén falla no lanza: devuelve null y lo registra sin datos', async () => {
    read.mockRejectedValue(new Error('Keystore no disponible: dark'));

    await expect(settingsRepository.readTheme()).resolves.toBeNull();

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ level: 'warn', event: 'settings.theme_read_failed' });
    expect(JSON.stringify(records[0]?.fields)).not.toMatch(/Keystore|dark/u);
  });
});

describe('settingsRepository.writeTheme', () => {
  it('guarda la opción', async () => {
    await settingsRepository.writeTheme('dark');

    expect(write).toHaveBeenCalledWith('theme', 'dark');
  });

  it('dos cambios seguidos se guardan EN ORDEN: la segunda escritura espera a la primera', async () => {
    const releases: (() => void)[] = [];
    write.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          releases.push(resolve);
        }),
    );

    const first = settingsRepository.writeTheme('light');
    const second = settingsRepository.writeTheme('dark');
    await Promise.resolve();
    expect(write.mock.calls).toEqual([['theme', 'light']]);

    releases[0]?.();
    await first;
    await Promise.resolve();
    expect(write.mock.calls).toEqual([
      ['theme', 'light'],
      ['theme', 'dark'],
    ]);

    releases[1]?.();
    await second;
  });

  it('si una escritura falla, la siguiente se hace igualmente', async () => {
    write.mockRejectedValueOnce(new Error('Keystore no disponible'));

    await settingsRepository.writeTheme('light');
    await settingsRepository.writeTheme('dark');

    expect(write.mock.calls).toEqual([
      ['theme', 'light'],
      ['theme', 'dark'],
    ]);
  });

  it('si el almacén falla no lanza y lo registra sin datos', async () => {
    write.mockRejectedValue(new Error('Keystore no disponible'));

    await expect(settingsRepository.writeTheme('light')).resolves.toBeUndefined();

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ level: 'warn', event: 'settings.theme_write_failed' });
  });
});
