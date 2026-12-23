import type { DeviceReminder } from '@/core/notifications';

import type * as ApplyReminders from '../apply-reminders';

type Module = typeof ApplyReminders;

const mockPermission = jest.fn();
const mockReplace = jest.fn();
const mockClear = jest.fn();
jest.mock('@/core/notifications', () => ({
  getPushPermission: () => mockPermission() as unknown,
  replaceDeviceReminders: (...args: unknown[]) => mockReplace(...args) as unknown,
  clearDeviceReminders: () => mockClear() as unknown,
}));

const reminder = (id: string): DeviceReminder => ({
  id,
  title: 'Título',
  body: 'Texto',
  hour: 8,
  minute: 0,
  weekday: null,
  data: {},
});
const A = [reminder('a')];
const B = [reminder('b')];

/** Cada prueba es un arranque de la app: el módulo guarda lo ya programado en memoria. */
function start(): Module {
  let loaded: Module | undefined;
  jest.isolateModules(() => {
    loaded = jest.requireActual<Module>('../apply-reminders');
  });
  if (loaded === undefined) {
    throw new Error('no se pudo cargar el módulo');
  }
  return loaded;
}

beforeEach(() => {
  mockPermission.mockReset().mockResolvedValue('granted');
  mockReplace.mockReset().mockResolvedValue(undefined);
  mockClear.mockReset().mockResolvedValue(undefined);
});

describe('applyReminders', () => {
  it('programa al arrancar, y luego solo si cambia algo', async () => {
    const { applyReminders } = start();
    await applyReminders(A, 'Canal');
    await applyReminders([reminder('a')], 'Canal');
    expect(mockReplace.mock.calls).toEqual([[A, 'Canal']]);

    await applyReminders(B, 'Canal');
    await applyReminders(A, 'Canal');
    expect(mockReplace.mock.calls.map(([list]) => list as unknown)).toEqual([A, B, A]);
  });

  it('sin permiso no programa nada; al darlo, `reapplyReminders` programa lo último pedido', async () => {
    const { applyReminders, reapplyReminders } = start();
    mockPermission.mockResolvedValue('denied');
    await applyReminders(A, 'Canal');
    await applyReminders(B, 'Canal');
    expect(mockReplace).not.toHaveBeenCalled();

    mockPermission.mockResolvedValue('granted');
    await reapplyReminders();
    expect(mockReplace.mock.calls).toEqual([[B, 'Canal']]);
  });

  it('un fallo se lanza, no bloquea lo siguiente y se puede repetir lo mismo', async () => {
    const { applyReminders } = start();
    await applyReminders(A, 'Canal');
    mockReplace.mockRejectedValueOnce(new Error('sistema'));
    await expect(applyReminders(B, 'Canal')).rejects.toThrow('sistema');

    // Se quedó a medias: ni lo de antes ni lo nuevo se dan por programados.
    await applyReminders(A, 'Canal');
    expect(mockReplace).toHaveBeenCalledTimes(3);
  });

  it('de una en una: la segunda espera a que acabe la primera', async () => {
    const { applyReminders } = start();
    const events: string[] = [];
    mockReplace.mockImplementation(async (list: DeviceReminder[]) => {
      events.push(`empieza ${list[0]?.id ?? ''}`);
      await Promise.resolve();
      await Promise.resolve();
      events.push(`acaba ${list[0]?.id ?? ''}`);
    });
    const first = applyReminders(A, 'Canal');
    // La primera ya mira el permiso con su lista antes de que se pida la segunda.
    await Promise.resolve();
    await Promise.all([first, applyReminders(B, 'Canal')]);
    expect(events).toEqual(['empieza a', 'acaba a', 'empieza b', 'acaba b']);
  });
});

describe('clearReminders', () => {
  it('quita los del móvil después de lo que estuviera en marcha y olvida lo pedido', async () => {
    const { applyReminders, clearReminders, reapplyReminders } = start();
    const events: string[] = [];
    mockReplace.mockImplementation(async () => {
      await Promise.resolve();
      events.push('programa');
    });
    mockClear.mockImplementation(() => {
      events.push('quita');
      return Promise.resolve();
    });
    const first = applyReminders(A, 'Canal');
    await Promise.resolve();
    await Promise.all([first, clearReminders()]);
    expect(events).toEqual(['programa', 'quita']);

    await reapplyReminders();
    expect(events).toHaveLength(2);
  });

  it('lo que aún esperaba turno al cerrar la sesión ya no se programa', async () => {
    const { applyReminders, clearReminders } = start();
    await Promise.all([applyReminders(A, 'Canal'), clearReminders()]);
    expect(mockReplace).not.toHaveBeenCalled();
    expect(mockClear).toHaveBeenCalledTimes(1);
  });

  it('después de quitarlos, los mismos se vuelven a programar', async () => {
    const { applyReminders, clearReminders } = start();
    await applyReminders(A, 'Canal');
    await clearReminders();
    await applyReminders(A, 'Canal');
    expect(mockReplace).toHaveBeenCalledTimes(2);
  });
});
