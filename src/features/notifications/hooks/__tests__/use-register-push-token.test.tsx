import { act, renderHook, waitFor } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import { addLogSink, resetLogSinks, type LogRecord } from '@/core/logging';
import { getPushDevice, getPushPermission } from '@/core/notifications';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';

import { pushTokensRepository } from '../../data/push-tokens-repository';
import { usePushRegistration } from '../push-registration-store';
import { useRegisterPushToken } from '../use-register-push-token';

jest.mock('@/core/notifications', () => ({
  getPushPermission: jest.fn(),
  getPushDevice: jest.fn(),
}));
jest.mock('../../data/push-tokens-repository', () => ({
  pushTokensRepository: { register: jest.fn(), revoke: jest.fn() },
}));

const permission = jest.mocked(getPushPermission);
const device = jest.mocked(getPushDevice);
const repo = jest.mocked(pushTokensRepository);

const TOKEN = 'ExponentPushToken[abcdefghijklmnop]';
const CHANNEL = 'Avisos de evocoach';

let handlers: ((state: AppStateStatus) => void)[] = [];
let removed = 0;
let records: LogRecord[] = [];

/** La app cambia de estado (por defecto, vuelve a primer plano). */
async function foreground(state: AppStateStatus = 'active') {
  await act(async () => {
    for (const handler of [...handlers]) {
      handler(state);
    }
  });
}

const signIn = async (id = 'u1') => {
  await act(async () => {
    useSessionStore.getState().applySession(fakeAuthSession(id));
  });
};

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
  permission.mockReset().mockResolvedValue('granted');
  device.mockReset().mockResolvedValue({ token: TOKEN, platform: 'android' });
  repo.register.mockReset().mockResolvedValue('row-1');
  addLogSink((record) => records.push(record));
});

afterEach(() => {
  jest.restoreAllMocks();
  resetLogSinks();
});

describe('useRegisterPushToken', () => {
  it('con sesión y el permiso ya concedido registra el token al entrar', async () => {
    await renderHook(() => useRegisterPushToken());

    await waitFor(() => {
      expect(usePushRegistration.getState().status).toBe('registered');
    });
    expect(device).toHaveBeenCalledWith(CHANNEL);
    expect(repo.register).toHaveBeenCalledWith({ token: TOKEN, platform: 'android' });
    expect(usePushRegistration.getState().userId).toBe('u1');
    expect(usePushRegistration.getState().token).toBe(TOKEN);
  });

  it.each(['undetermined', 'denied', 'blocked'] as const)(
    'con el permiso «%s» NO registra nada ni pide el permiso',
    async (state) => {
      permission.mockResolvedValue(state);

      await renderHook(() => useRegisterPushToken());
      await foreground();

      expect(device).not.toHaveBeenCalled();
      expect(repo.register).not.toHaveBeenCalled();
      expect(usePushRegistration.getState().status).toBe('idle');
    },
  );

  it('sin sesión no hace nada y deja el almacén vacío', async () => {
    useSessionStore.getState().applySession(null);

    await renderHook(() => useRegisterPushToken());
    await foreground();

    expect(permission).not.toHaveBeenCalled();
    expect(usePushRegistration.getState()).toMatchObject({ userId: null, status: 'idle' });
  });

  it('al cerrarse la sesión vacía lo registrado en memoria', async () => {
    await renderHook(() => useRegisterPushToken());
    await waitFor(() => {
      expect(usePushRegistration.getState().status).toBe('registered');
    });

    await act(async () => {
      useSessionStore.getState().applySession(null);
    });

    await waitFor(() => {
      expect(usePushRegistration.getState()).toMatchObject({
        userId: null,
        status: 'idle',
        token: null,
      });
    });
  });

  it('ya registrado, volver a primer plano NO lo registra otra vez', async () => {
    await renderHook(() => useRegisterPushToken());
    await waitFor(() => {
      expect(usePushRegistration.getState().status).toBe('registered');
    });

    await foreground();

    expect(repo.register).toHaveBeenCalledTimes(1);
  });

  it.each(['background', 'inactive'] as const)(
    'pasar a «%s» no vuelve a leer el permiso ni registra nada',
    async (state) => {
      permission.mockResolvedValue('blocked');
      await renderHook(() => useRegisterPushToken());
      permission.mockClear();
      permission.mockResolvedValue('granted');

      await foreground(state);

      expect(permission).not.toHaveBeenCalled();
      expect(repo.register).not.toHaveBeenCalled();
    },
  );

  it('mientras se registra, volver a primer plano no vuelve ni a leer el permiso', async () => {
    let finish!: (id: string) => void;
    repo.register.mockReturnValue(
      new Promise<string>((resolve) => {
        finish = resolve;
      }),
    );
    await renderHook(() => useRegisterPushToken());
    await waitFor(() => {
      expect(usePushRegistration.getState().status).toBe('registering');
      expect(repo.register).toHaveBeenCalledTimes(1);
    });
    permission.mockClear();

    await foreground();

    expect(permission).not.toHaveBeenCalled();
    expect(repo.register).toHaveBeenCalledTimes(1);
    // El registro pendiente se termina para no dejar estado suelto en el módulo para las pruebas siguientes.
    await act(async () => {
      finish('row-1');
    });
  });

  it('si el registro falló, volver a primer plano lo reintenta', async () => {
    repo.register.mockRejectedValueOnce(new AppError('network'));
    await renderHook(() => useRegisterPushToken());
    await waitFor(() => {
      expect(usePushRegistration.getState().status).toBe('failed');
    });

    await foreground();

    await waitFor(() => {
      expect(usePushRegistration.getState().status).toBe('registered');
    });
    expect(repo.register).toHaveBeenCalledTimes(2);
  });

  it('con el token revocado por un cierre de sesión en marcha, volver a primer plano NO lo registra otra vez', async () => {
    await renderHook(() => useRegisterPushToken());
    await waitFor(() => {
      expect(usePushRegistration.getState().status).toBe('registered');
    });
    usePushRegistration.getState().revoked();
    permission.mockClear();

    await foreground();

    expect(permission).not.toHaveBeenCalled();
    expect(repo.register).toHaveBeenCalledTimes(1);
    expect(usePushRegistration.getState().status).toBe('revoked');
  });

  it('un token revocado de otra cuenta no impide registrar el de la que entra', async () => {
    await renderHook(() => useRegisterPushToken());
    await waitFor(() => {
      expect(usePushRegistration.getState().status).toBe('registered');
    });
    usePushRegistration.getState().revoked();

    await signIn('u2');

    await waitFor(() => {
      expect(usePushRegistration.getState()).toMatchObject({ userId: 'u2', status: 'registered' });
    });
    expect(repo.register).toHaveBeenCalledTimes(2);
  });

  it('si el permiso se concede mientras la app está en segundo plano, lo registra al volver', async () => {
    permission.mockResolvedValue('blocked');
    await renderHook(() => useRegisterPushToken());
    expect(repo.register).not.toHaveBeenCalled();

    permission.mockResolvedValue('granted');
    await foreground();

    await waitFor(() => {
      expect(repo.register).toHaveBeenCalledTimes(1);
    });
  });

  it('un fallo al leer el permiso se registra sin enseñar nada', async () => {
    permission.mockRejectedValue(new AppError('push_unavailable'));

    await renderHook(() => useRegisterPushToken());

    await waitFor(() => {
      expect(records.some((r) => r.event === 'notifications.register_failed')).toBe(true);
    });
    expect(useToastStore.getState().toast).toBeNull();
  });

  it('un fallo al registrar se registra (sin el token) y no enseña ningún aviso', async () => {
    repo.register.mockRejectedValue(new AppError('network'));

    await renderHook(() => useRegisterPushToken());

    await waitFor(() => {
      expect(records.some((r) => r.event === 'notifications.register_failed')).toBe(true);
    });
    expect(useToastStore.getState().toast).toBeNull();
    expect(JSON.stringify(records)).not.toContain('abcdefghijklmnop');
  });

  it('al desmontar deja de escuchar la app y no registra si el permiso llega tarde', async () => {
    let answer!: (value: 'granted') => void;
    permission.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const { unmount } = await renderHook(() => useRegisterPushToken());

    await unmount();
    await act(async () => {
      answer('granted');
    });

    expect(removed).toBe(1);
    expect(repo.register).not.toHaveBeenCalled();
  });

  it('al cambiar de cuenta registra el dispositivo para la nueva', async () => {
    await renderHook(() => useRegisterPushToken());
    await waitFor(() => {
      expect(usePushRegistration.getState().userId).toBe('u1');
      expect(usePushRegistration.getState().status).toBe('registered');
    });

    await signIn('u2');

    await waitFor(() => {
      expect(usePushRegistration.getState().userId).toBe('u2');
      expect(usePushRegistration.getState().status).toBe('registered');
    });
    expect(repo.register).toHaveBeenCalledTimes(2);
  });
});
