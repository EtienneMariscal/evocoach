import { act, renderHook, waitFor } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import { addLogSink, resetLogSinks, type LogRecord } from '@/core/logging';
import {
  getPushDevice,
  getPushPermission,
  openNotificationSettings,
  requestPushPermission,
} from '@/core/notifications';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';

import { pushTokensRepository } from '../../data/push-tokens-repository';
import { usePushRegistration } from '../push-registration-store';
import { usePushSettings } from '../use-push-settings';

jest.mock('@/core/notifications', () => ({
  getPushPermission: jest.fn(),
  requestPushPermission: jest.fn(),
  getPushDevice: jest.fn(),
  openNotificationSettings: jest.fn(),
}));
jest.mock('../../data/push-tokens-repository', () => ({
  pushTokensRepository: { register: jest.fn(), revoke: jest.fn() },
}));

const readPermission = jest.mocked(getPushPermission);
const askPermission = jest.mocked(requestPushPermission);
const device = jest.mocked(getPushDevice);
const openSettings = jest.mocked(openNotificationSettings);
const repo = jest.mocked(pushTokensRepository);

const TOKEN = 'ExponentPushToken[abcdefghijklmnop]';
const CHANNEL = 'Avisos de evocoach';

let handlers: ((state: AppStateStatus) => void)[] = [];
let removed = 0;
let records: LogRecord[] = [];

async function foreground() {
  await act(async () => {
    for (const handler of [...handlers]) {
      handler('active');
    }
  });
}

beforeEach(() => {
  handlers = [];
  removed = 0;
  records = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((
    _type: string,
    handler: (state: AppStateStatus) => void,
  ) => {
    handlers.push(handler);
    return {
      remove: () => {
        removed += 1;
        handlers = handlers.filter((candidate) => candidate !== handler);
      },
    };
  }) as never);
  useSessionStore.setState(LOADING_SESSION);
  useSessionStore.getState().applySession(fakeAuthSession('u1'));
  useToastStore.setState({ toast: null });
  usePushRegistration.getState().reset();
  readPermission.mockReset().mockResolvedValue('undetermined');
  askPermission.mockReset().mockResolvedValue('granted');
  device.mockReset().mockResolvedValue({ token: TOKEN, platform: 'android' });
  openSettings.mockReset().mockResolvedValue(undefined);
  repo.register.mockReset().mockResolvedValue('row-1');
  addLogSink((record) => records.push(record));
});

afterEach(() => {
  jest.restoreAllMocks();
  resetLogSinks();
});

const toast = () => useToastStore.getState().toast;

describe('el estado de la tarjeta', () => {
  it('mientras lee el permiso es «loading»', async () => {
    readPermission.mockReturnValue(new Promise(() => undefined));

    const { result } = await renderHook(() => usePushSettings());

    expect(result.current.view).toBe('loading');
  });

  it.each([
    ['undetermined', 'ask'],
    ['denied', 'ask'],
    ['blocked', 'settings'],
    ['granted', 'activating'],
  ] as const)('con el permiso «%s» es «%s»', async (state, view) => {
    readPermission.mockResolvedValue(state);

    const { result } = await renderHook(() => usePushSettings());

    await waitFor(() => {
      expect(result.current.view).toBe(view);
    });
  });

  it('con el permiso y el dispositivo registrado es «on»', async () => {
    readPermission.mockResolvedValue('granted');
    const { result } = await renderHook(() => usePushSettings());

    await act(async () => {
      usePushRegistration.getState().begin('u1');
      usePushRegistration.getState().succeed('u1', TOKEN);
    });

    await waitFor(() => {
      expect(result.current.view).toBe('on');
    });
  });

  it('si el sistema no deja leer el permiso es «unavailable» y se registra sin datos', async () => {
    readPermission.mockRejectedValue(new AppError('push_unavailable'));

    const { result } = await renderHook(() => usePushSettings());

    await waitFor(() => {
      expect(result.current.view).toBe('unavailable');
    });
    expect(records.some((r) => r.event === 'notifications.permission_read_failed')).toBe(true);
  });

  it('vuelve a leer el permiso cada vez que la app pasa a primer plano (pudo activarse en los ajustes)', async () => {
    readPermission.mockResolvedValue('blocked');
    const { result } = await renderHook(() => usePushSettings());
    await waitFor(() => {
      expect(result.current.view).toBe('settings');
    });

    readPermission.mockResolvedValue('granted');
    await foreground();

    await waitFor(() => {
      expect(result.current.view).toBe('activating');
    });
  });

  it('al desmontar deja de escuchar la app', async () => {
    const { unmount } = await renderHook(() => usePushSettings());

    await unmount();

    expect(removed).toBe(1);
  });
});

describe('activar los avisos', () => {
  it('pide el permiso con el nombre del canal y, concedido, registra el dispositivo', async () => {
    const { result } = await renderHook(() => usePushSettings());
    await waitFor(() => {
      expect(result.current.view).toBe('ask');
    });

    await act(async () => {
      await result.current.enable();
    });

    expect(askPermission).toHaveBeenCalledWith(CHANNEL);
    expect(device).toHaveBeenCalledWith(CHANNEL);
    expect(repo.register).toHaveBeenCalledWith({ token: TOKEN, platform: 'android' });
    expect(result.current.view).toBe('on');
    expect(result.current.busy).toBe(false);
    expect(toast()).toBeNull();
  });

  it('mientras se pide está ocupado', async () => {
    let answer!: (value: 'granted') => void;
    askPermission.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const { result } = await renderHook(() => usePushSettings());

    let run!: Promise<void>;
    await act(async () => {
      run = result.current.enable();
    });
    expect(result.current.busy).toBe(true);
    await act(async () => {
      answer('granted');
      await run;
    });

    expect(result.current.busy).toBe(false);
  });

  it('si se niega pero se puede volver a preguntar, sigue en «ask» y no registra nada', async () => {
    askPermission.mockResolvedValue('denied');
    const { result } = await renderHook(() => usePushSettings());

    await act(async () => {
      await result.current.enable();
    });

    expect(result.current.view).toBe('ask');
    expect(device).not.toHaveBeenCalled();
    expect(repo.register).not.toHaveBeenCalled();
    expect(toast()).toBeNull();
  });

  it('si el sistema ya no deja preguntar, pasa a «settings»', async () => {
    askPermission.mockResolvedValue('blocked');
    const { result } = await renderHook(() => usePushSettings());

    await act(async () => {
      await result.current.enable();
    });

    expect(result.current.view).toBe('settings');
    expect(repo.register).not.toHaveBeenCalled();
  });

  it('si no se puede pedir el permiso, avisa con el texto de su código y ofrece reintentar', async () => {
    askPermission.mockRejectedValueOnce(new AppError('push_unavailable'));
    const { result } = await renderHook(() => usePushSettings());

    await act(async () => {
      await result.current.enable();
    });

    expect(toast()?.messageKey).toBe('errors:push_unavailable');
    expect(toast()?.onRetry).toBeDefined();
    expect(result.current.busy).toBe(false);

    await act(async () => {
      toast()?.onRetry?.();
    });
    await waitFor(() => {
      expect(repo.register).toHaveBeenCalledTimes(1);
    });
  });

  it('si el servidor rechaza el registro, avisa y la tarjeta queda en «failed»', async () => {
    repo.register.mockRejectedValue(new AppError('network'));
    const { result } = await renderHook(() => usePushSettings());

    await act(async () => {
      await result.current.enable();
    });

    expect(toast()?.messageKey).toBe('errors:network');
    expect(result.current.view).toBe('failed');
  });

  it('reintentar con el permiso ya concedido solo repite el registro', async () => {
    readPermission.mockResolvedValue('granted');
    repo.register.mockRejectedValueOnce(new AppError('network'));
    const { result } = await renderHook(() => usePushSettings());
    await act(async () => {
      await result.current.enable();
    });
    expect(result.current.view).toBe('failed');

    await act(async () => {
      await result.current.enable();
    });

    expect(askPermission).toHaveBeenCalledTimes(2);
    expect(repo.register).toHaveBeenCalledTimes(2);
    expect(result.current.view).toBe('on');
  });

  it('sin sesión no hace nada', async () => {
    useSessionStore.getState().applySession(null);
    const { result } = await renderHook(() => usePushSettings());

    await act(async () => {
      await result.current.enable();
    });

    expect(askPermission).not.toHaveBeenCalled();
    expect(result.current.busy).toBe(false);
  });
});

describe('abrir los ajustes del móvil', () => {
  it('abre los ajustes del sistema', async () => {
    const { result } = await renderHook(() => usePushSettings());

    await act(async () => {
      result.current.openSettings();
    });

    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  it('si no se pueden abrir, se registra sin enseñar ningún aviso', async () => {
    openSettings.mockRejectedValue(new Error('sin ajustes'));
    const { result } = await renderHook(() => usePushSettings());

    await act(async () => {
      result.current.openSettings();
    });

    await waitFor(() => {
      expect(records.some((r) => r.event === 'notifications.open_settings_failed')).toBe(true);
    });
    expect(toast()).toBeNull();
  });
});
