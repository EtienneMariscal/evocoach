import {
  getExpoPushTokenAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  setNotificationChannelAsync,
} from 'expo-notifications';
import { Linking, Platform } from 'react-native';

import { AppError } from '@/core/errors';

import {
  PUSH_CHANNEL_ID,
  getPushDevice,
  getPushPermission,
  openNotificationSettings,
  requestPushPermission,
} from '../push-device';

// La suite sustituye este adaptador por uno sin permiso (`jest-setup.ts`): aquí se prueba el de verdad.
jest.unmock('@/core/notifications/push-device');
jest.mock('expo-notifications', () => ({
  AndroidImportance: { DEFAULT: 5 },
  getExpoPushTokenAsync: jest.fn(),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  setNotificationChannelAsync: jest.fn(),
}));
const mockConstants: { expoConfig: unknown } = { expoConfig: null };
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return mockConstants.expoConfig;
    },
  },
}));

const getPermissions = jest.mocked(getPermissionsAsync);
const requestPermissions = jest.mocked(requestPermissionsAsync);
const getToken = jest.mocked(getExpoPushTokenAsync);
const setChannel = jest.mocked(setNotificationChannelAsync);

const permission = (granted: boolean, status: string, canAskAgain: boolean) =>
  ({ granted, status, canAskAgain, expires: 'never' }) as never;

const TOKEN = 'ExponentPushToken[abcdefghijklmnop]';

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Se esperaba un rechazo y la promesa se resolvió.');
}

beforeEach(() => {
  jest.replaceProperty(Platform, 'OS', 'android');
  mockConstants.expoConfig = { extra: { eas: { projectId: 'proj-1' } } };
  getPermissions.mockReset().mockResolvedValue(permission(false, 'undetermined', true));
  requestPermissions.mockReset().mockResolvedValue(permission(true, 'granted', true));
  getToken.mockReset().mockResolvedValue({ type: 'expo', data: TOKEN });
  setChannel.mockReset().mockResolvedValue(null);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('getPushPermission', () => {
  it.each([
    [permission(true, 'granted', true), 'granted'],
    [permission(false, 'undetermined', true), 'undetermined'],
    [permission(false, 'denied', true), 'denied'],
    [permission(false, 'denied', false), 'blocked'],
  ])('traduce la respuesta del sistema (%#)', async (reply, expected) => {
    getPermissions.mockResolvedValue(reply);

    await expect(getPushPermission()).resolves.toBe(expected);
  });

  it('no pregunta ni crea el canal', async () => {
    await getPushPermission();

    expect(requestPermissions).not.toHaveBeenCalled();
    expect(setChannel).not.toHaveBeenCalled();
  });

  it('si el módulo falla, lanza «push_unavailable» sin su mensaje', async () => {
    getPermissions.mockRejectedValue(new TypeError('/data/user/0/es.evocoach/secreto'));

    const error = await rejection(getPushPermission());

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('push_unavailable');
    expect((error as AppError).cause).toEqual({ source: 'unknown', name: 'TypeError' });
    expect(JSON.stringify((error as AppError).cause)).not.toContain('secreto');
  });
});

describe('requestPushPermission', () => {
  it('en Android crea el canal ANTES de preguntar (si no, el diálogo no sale en Android 13)', async () => {
    const result = await requestPushPermission('Avisos');

    expect(result).toBe('granted');
    expect(setChannel).toHaveBeenCalledWith(PUSH_CHANNEL_ID, { name: 'Avisos', importance: 5 });
    expect(setChannel.mock.invocationCallOrder[0]).toBeLessThan(
      requestPermissions.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('el canal se llama «default»', () => {
    expect(PUSH_CHANNEL_ID).toBe('default');
  });

  it('en iOS no crea ningún canal', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');

    await requestPushPermission('Avisos');

    expect(setChannel).not.toHaveBeenCalled();
    expect(requestPermissions).toHaveBeenCalledTimes(1);
  });

  it('si ya estaba concedido no vuelve a preguntar', async () => {
    getPermissions.mockResolvedValue(permission(true, 'granted', true));

    await expect(requestPushPermission('Avisos')).resolves.toBe('granted');

    expect(requestPermissions).not.toHaveBeenCalled();
  });

  it('si está bloqueado no intenta el diálogo y lo dice', async () => {
    getPermissions.mockResolvedValue(permission(false, 'denied', false));

    await expect(requestPushPermission('Avisos')).resolves.toBe('blocked');

    expect(requestPermissions).not.toHaveBeenCalled();
  });

  it('si estaba negado pero se puede preguntar, pregunta', async () => {
    getPermissions.mockResolvedValue(permission(false, 'denied', true));
    requestPermissions.mockResolvedValue(permission(false, 'denied', true));

    await expect(requestPushPermission('Avisos')).resolves.toBe('denied');
    expect(requestPermissions).toHaveBeenCalledTimes(1);
  });

  it('si la segunda negativa ya no deja preguntar, queda bloqueado', async () => {
    requestPermissions.mockResolvedValue(permission(false, 'denied', false));

    await expect(requestPushPermission('Avisos')).resolves.toBe('blocked');
  });

  it('si el módulo falla, lanza «push_unavailable»', async () => {
    requestPermissions.mockRejectedValue(new Error('boom'));

    const error = await rejection(requestPushPermission('Avisos'));

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('push_unavailable');
  });

  it('también si no se puede crear el canal', async () => {
    setChannel.mockRejectedValue(new Error('boom'));

    const error = await rejection(requestPushPermission('Avisos'));

    expect((error as AppError).code).toBe('push_unavailable');
    expect(requestPermissions).not.toHaveBeenCalled();
  });
});

describe('getPushDevice', () => {
  it('crea el canal, pide el token con el proyecto de EAS y lo devuelve con la plataforma', async () => {
    const device = await getPushDevice('Avisos');

    expect(device).toEqual({ token: TOKEN, platform: 'android' });
    expect(getToken).toHaveBeenCalledWith({ projectId: 'proj-1' });
    expect(setChannel).toHaveBeenCalledWith(PUSH_CHANNEL_ID, { name: 'Avisos', importance: 5 });
    expect(setChannel.mock.invocationCallOrder[0]).toBeLessThan(
      getToken.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('en iOS la plataforma es «ios» y no hay canal', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');

    await expect(getPushDevice('Avisos')).resolves.toEqual({ token: TOKEN, platform: 'ios' });
    expect(setChannel).not.toHaveBeenCalled();
  });

  it.each([
    ['sin configuración', null],
    ['sin extra', {}],
    ['sin eas', { extra: {} }],
    ['sin projectId', { extra: { eas: {} } }],
    ['con projectId vacío', { extra: { eas: { projectId: '' } } }],
    ['con projectId que no es texto', { extra: { eas: { projectId: 7 } } }],
    ['con extra que no es un objeto', { extra: 'x' }],
    ['con eas que no es un objeto', { extra: { eas: 'x' } }],
  ])('%s: «push_unavailable» sin llamar al servidor de Expo', async (_name, config) => {
    mockConstants.expoConfig = config;

    const error = await rejection(getPushDevice('Avisos'));

    expect((error as AppError).code).toBe('push_unavailable');
    expect(getToken).not.toHaveBeenCalled();
  });

  it('en una plataforma que no es android ni ios, «push_unavailable»', async () => {
    jest.replaceProperty(Platform, 'OS', 'web');

    const error = await rejection(getPushDevice('Avisos'));

    expect((error as AppError).code).toBe('push_unavailable');
    expect(getToken).not.toHaveBeenCalled();
  });

  it('si Expo no da el token (sin red, sin Firebase), «push_unavailable» sin su mensaje', async () => {
    getToken.mockRejectedValue(new Error('java.io.IOException: SERVICE_NOT_AVAILABLE'));

    const error = await rejection(getPushDevice('Avisos'));

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('push_unavailable');
    expect((error as AppError).cause).toEqual({ source: 'unknown', name: 'Error' });
  });
});

describe('openNotificationSettings', () => {
  it('abre los ajustes de la app en el sistema', async () => {
    const open = jest.spyOn(Linking, 'openSettings').mockResolvedValue();

    await openNotificationSettings();

    expect(open).toHaveBeenCalledTimes(1);
  });
});
