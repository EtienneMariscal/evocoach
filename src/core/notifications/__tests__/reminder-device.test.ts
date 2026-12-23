import {
  cancelScheduledNotificationAsync,
  getAllScheduledNotificationsAsync,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
} from 'expo-notifications';
import { Platform } from 'react-native';

import {
  clearDeviceReminders,
  replaceDeviceReminders,
  type DeviceReminder,
} from '../reminder-device';

// La suite sustituye este adaptador por uno vacío (`jest-setup.ts`): aquí se prueba el de verdad.
jest.unmock('@/core/notifications/reminder-device');
jest.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 5 },
  SchedulableTriggerInputTypes: { DAILY: 'daily', WEEKLY: 'weekly' },
  cancelScheduledNotificationAsync: jest.fn(),
  getAllScheduledNotificationsAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(),
  setNotificationChannelAsync: jest.fn(),
}));

const cancel = jest.mocked(cancelScheduledNotificationAsync);
const getAll = jest.mocked(getAllScheduledNotificationsAsync);
const schedule = jest.mocked(scheduleNotificationAsync);
const setChannel = jest.mocked(setNotificationChannelAsync);

let calls: string[] = [];

const scheduled = (...ids: string[]) => {
  getAll.mockResolvedValue(ids.map((identifier) => ({ identifier })) as never);
};

const reminder = (id: string, weekday: number | null): DeviceReminder => ({
  id,
  title: 'Recordatorio',
  body: 'Abre evocoach.',
  hour: 18,
  minute: 5,
  weekday,
  data: { reminder: id },
});

beforeEach(() => {
  calls = [];
  jest.replaceProperty(Platform, 'OS', 'android');
  scheduled();
  cancel.mockReset().mockImplementation((id) => {
    calls.push(`cancel ${id}`);
    return Promise.resolve();
  });
  schedule.mockReset().mockImplementation((request) => {
    calls.push(`schedule ${request.identifier ?? ''}`);
    return Promise.resolve('');
  });
  setChannel.mockReset().mockImplementation((id) => {
    calls.push(`channel ${id}`);
    return Promise.resolve(null);
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('replaceDeviceReminders', () => {
  it('programa uno diario y uno semanal en su canal, que crea antes', async () => {
    await replaceDeviceReminders([reminder('a', null), reminder('b', 1)], 'Recordatorios');

    expect(calls).toEqual(['channel reminders', 'schedule reminder:a', 'schedule reminder:b']);
    expect(setChannel).toHaveBeenCalledWith('reminders', { name: 'Recordatorios', importance: 5 });
    expect(schedule).toHaveBeenNthCalledWith(1, {
      identifier: 'reminder:a',
      content: { title: 'Recordatorio', body: 'Abre evocoach.', data: { reminder: 'a' } },
      trigger: { type: 'daily', hour: 18, minute: 5, channelId: 'reminders' },
    });
    expect(schedule).toHaveBeenNthCalledWith(2, {
      identifier: 'reminder:b',
      content: { title: 'Recordatorio', body: 'Abre evocoach.', data: { reminder: 'b' } },
      trigger: { type: 'weekly', weekday: 2, hour: 18, minute: 5, channelId: 'reminders' },
    });
  });

  it.each([
    [1, 2],
    [5, 6],
    [6, 7],
    [7, 1],
  ])('el día %i de la base (lunes = 1) es el %i de Expo (domingo = 1)', async (iso, expo) => {
    await replaceDeviceReminders([reminder('a', iso)], 'Recordatorios');
    expect(schedule.mock.calls[0]?.[0].trigger).toMatchObject({ weekday: expo });
  });

  it('quita los que sobran, no toca los que no son recordatorios y vuelve a programar los que siguen', async () => {
    scheduled('reminder:a', 'reminder:viejo', 'otra-cosa');
    await replaceDeviceReminders([reminder('a', null)], 'Recordatorios');

    expect(calls).toEqual(['cancel reminder:viejo', 'channel reminders', 'schedule reminder:a']);
  });

  it('con la lista vacía solo quita: no crea el canal', async () => {
    scheduled('reminder:a');
    await replaceDeviceReminders([], 'Recordatorios');
    expect(calls).toEqual(['cancel reminder:a']);
  });

  it('en iOS no hay canales', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    await replaceDeviceReminders([reminder('a', null)], 'Recordatorios');
    expect(calls).toEqual(['schedule reminder:a']);
  });

  it('un fallo del sistema sale como push_unavailable, sin su mensaje', async () => {
    schedule.mockRejectedValue(new TypeError('token secreto'));
    const error: unknown = await replaceDeviceReminders([reminder('a', null)], 'R').catch(
      (reason: unknown) => reason,
    );
    expect(error).toMatchObject({ code: 'push_unavailable', cause: { name: 'TypeError' } });
    expect(JSON.stringify(error)).not.toContain('secreto');
  });
});

describe('clearDeviceReminders', () => {
  it('quita todos los recordatorios y nada más', async () => {
    scheduled('reminder:a', 'otra-cosa', 'reminder:b');
    await clearDeviceReminders();
    expect(calls).toEqual(['cancel reminder:a', 'cancel reminder:b']);
  });

  it('un fallo sale como push_unavailable', async () => {
    getAll.mockRejectedValue('x');
    await expect(clearDeviceReminders()).rejects.toMatchObject({ code: 'push_unavailable' });
  });
});
