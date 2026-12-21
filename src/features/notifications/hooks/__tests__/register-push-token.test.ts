import { AppError } from '@/core/errors';
import { addLogSink, resetLogSinks, type LogRecord } from '@/core/logging';
import { getPushDevice } from '@/core/notifications';

import { pushTokensRepository } from '../../data/push-tokens-repository';
import { usePushRegistration } from '../push-registration-store';
import {
  REGISTER_TIMEOUT_MS,
  REVOKE_TIMEOUT_MS,
  registerPushToken,
  revokeRegisteredPushToken,
} from '../register-push-token';

jest.mock('@/core/notifications', () => ({ getPushDevice: jest.fn() }));
jest.mock('../../data/push-tokens-repository', () => ({
  pushTokensRepository: { register: jest.fn(), revoke: jest.fn() },
}));

const device = jest.mocked(getPushDevice);
const repo = jest.mocked(pushTokensRepository);

const TOKEN = 'ExponentPushToken[abcdefghijklmnop]';
const OTHER_TOKEN = 'ExponentPushToken[qrstuvwxyz0123456]';
const ANDROID = { token: TOKEN, platform: 'android' } as const;

let records: LogRecord[] = [];

/** Una promesa que se resuelve o rechaza a mano, para controlar el orden en que acaban las llamadas. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Se esperaba un rechazo y la promesa se resolvió.');
}

beforeEach(() => {
  usePushRegistration.getState().reset();
  device.mockReset().mockResolvedValue(ANDROID);
  repo.register.mockReset().mockResolvedValue('row-1');
  repo.revoke.mockReset().mockResolvedValue(undefined);
  records = [];
  addLogSink((record) => records.push(record));
});

afterEach(() => {
  resetLogSinks();
  jest.useRealTimers();
});

const state = () => {
  const { userId, status, token } = usePushRegistration.getState();
  return { userId, status, token };
};

describe('registerPushToken', () => {
  it('pide el token con el nombre del canal, lo registra en el servidor y lo guarda en el almacén', async () => {
    await registerPushToken('u1', 'Avisos');

    expect(device).toHaveBeenCalledWith('Avisos');
    expect(repo.register).toHaveBeenCalledWith(ANDROID);
    expect(state()).toEqual({ userId: 'u1', status: 'registered', token: TOKEN });
  });

  it('mientras se registra el estado es «registering»', async () => {
    const pending = deferred<string>();
    repo.register.mockReturnValue(pending.promise);

    const run = registerPushToken('u1', 'Avisos');
    await Promise.resolve();

    expect(state().status).toBe('registering');
    pending.resolve('row-1');
    await run;
    expect(state().status).toBe('registered');
  });

  it('si el sistema no da el token, falla con su error y no llama al servidor', async () => {
    device.mockRejectedValue(new AppError('push_unavailable'));

    const error = await rejection(registerPushToken('u1', 'Avisos'));

    expect((error as AppError).code).toBe('push_unavailable');
    expect(repo.register).not.toHaveBeenCalled();
    expect(state()).toEqual({ userId: 'u1', status: 'failed', token: null });
  });

  it('un token con una forma que la base rechazaría ni se envía: «push_unavailable»', async () => {
    device.mockResolvedValue({ token: 'ExponentPushToken[corto]', platform: 'android' });

    const error = await rejection(registerPushToken('u1', 'Avisos'));

    expect((error as AppError).code).toBe('push_unavailable');
    expect(repo.register).not.toHaveBeenCalled();
    expect(state().status).toBe('failed');
  });

  it('si el servidor lo rechaza, falla con su error y queda «failed»', async () => {
    repo.register.mockRejectedValue(new AppError('network'));

    const error = await rejection(registerPushToken('u1', 'Avisos'));

    expect((error as AppError).code).toBe('network');
    expect(state()).toEqual({ userId: 'u1', status: 'failed', token: null });
  });

  it('un segundo intento tras un fallo vuelve a pedirlo todo', async () => {
    repo.register.mockRejectedValueOnce(new AppError('network'));
    await rejection(registerPushToken('u1', 'Avisos'));

    await registerPushToken('u1', 'Avisos');

    expect(repo.register).toHaveBeenCalledTimes(2);
    expect(state().status).toBe('registered');
  });

  it('dos llamadas a la vez de la misma cuenta comparten UN registro', async () => {
    const pending = deferred<string>();
    repo.register.mockReturnValue(pending.promise);

    const first = registerPushToken('u1', 'Avisos');
    const second = registerPushToken('u1', 'Avisos');
    let secondDone = false;
    void second.then(() => {
      secondDone = true;
    });
    await Promise.resolve();
    await Promise.resolve();
    // La segunda NO termina antes que el registro que comparte.
    expect(secondDone).toBe(false);
    pending.resolve('row-1');
    await Promise.all([first, second]);

    expect(secondDone).toBe(true);
    expect(device).toHaveBeenCalledTimes(1);
    expect(repo.register).toHaveBeenCalledTimes(1);
  });

  it('terminado un registro, el siguiente de la misma cuenta empieza de nuevo', async () => {
    await registerPushToken('u1', 'Avisos');
    await registerPushToken('u1', 'Avisos');

    expect(repo.register).toHaveBeenCalledTimes(2);
  });

  it('otra cuenta no reutiliza el registro en curso de la anterior', async () => {
    const first = deferred<string>();
    repo.register.mockReturnValueOnce(first.promise);
    device.mockResolvedValueOnce(ANDROID).mockResolvedValueOnce({
      token: OTHER_TOKEN,
      platform: 'android',
    });

    const runA = registerPushToken('u1', 'Avisos');
    await Promise.resolve();
    const runB = registerPushToken('u2', 'Avisos');
    await runB;
    first.resolve('row-1');
    await runA;

    expect(device).toHaveBeenCalledTimes(2);
    // La cuenta que ya estaba dentro no se pisa con el registro tardío de la anterior.
    expect(state()).toEqual({ userId: 'u2', status: 'registered', token: OTHER_TOKEN });
  });

  it('cuando acaba el registro de una cuenta que ya no es la actual, no suelta el de la actual', async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    repo.register.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    device.mockResolvedValueOnce(ANDROID).mockResolvedValueOnce({
      token: OTHER_TOKEN,
      platform: 'android',
    });

    const runA = registerPushToken('u1', 'Avisos');
    await Promise.resolve();
    const runB = registerPushToken('u2', 'Avisos');
    await Promise.resolve();
    first.resolve('row-1');
    await runA;
    // La de u2 sigue en curso: una nueva petición de u2 se une a ella en lugar de empezar otra.
    const runB2 = registerPushToken('u2', 'Avisos');
    second.resolve('row-2');
    await Promise.all([runB, runB2]);

    expect(device).toHaveBeenCalledTimes(2);
    expect(repo.register).toHaveBeenCalledTimes(2);
  });

  it('si la sesión se cierra mientras se registra, el resultado no se guarda', async () => {
    const pending = deferred<string>();
    repo.register.mockReturnValue(pending.promise);

    const run = registerPushToken('u1', 'Avisos');
    await Promise.resolve();
    usePushRegistration.getState().reset();
    pending.resolve('row-1');
    await run;

    expect(state()).toEqual({ userId: null, status: 'idle', token: null });
  });
});

describe('el tope de tiempo del registro', () => {
  it('son treinta segundos', () => {
    expect(REGISTER_TIMEOUT_MS).toBe(30_000);
  });

  it('una petición que no responde se rechaza como «network» y deja el registro en «failed»', async () => {
    jest.useFakeTimers();
    repo.register.mockReturnValue(new Promise<string>(() => undefined));

    const run = registerPushToken('u1', 'Avisos');
    const result = rejection(run);
    await jest.advanceTimersByTimeAsync(REGISTER_TIMEOUT_MS - 1);
    expect(state().status).toBe('registering');
    await jest.advanceTimersByTimeAsync(1);

    expect(((await result) as AppError).code).toBe('network');
    expect(state()).toEqual({ userId: 'u1', status: 'failed', token: null });
  });

  it('tras el tope se puede reintentar: el registro colgado ya no se reutiliza', async () => {
    jest.useFakeTimers();
    repo.register.mockReturnValueOnce(new Promise<string>(() => undefined));
    const stuck = rejection(registerPushToken('u1', 'Avisos'));
    await jest.advanceTimersByTimeAsync(REGISTER_TIMEOUT_MS);
    await stuck;

    await registerPushToken('u1', 'Avisos');

    expect(device).toHaveBeenCalledTimes(2);
    expect(repo.register).toHaveBeenCalledTimes(2);
    expect(state()).toEqual({ userId: 'u1', status: 'registered', token: TOKEN });
  });

  it('un registro que acaba a tiempo no deja ningún temporizador vivo', async () => {
    jest.useFakeTimers();

    await registerPushToken('u1', 'Avisos');

    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('revokeRegisteredPushToken', () => {
  it('sin token registrado no hace nada', async () => {
    await revokeRegisteredPushToken();

    expect(repo.revoke).not.toHaveBeenCalled();
    expect(state().status).toBe('idle');
  });

  it('revoca el token registrado y deja el almacén en «revoked», sin token', async () => {
    await registerPushToken('u1', 'Avisos');

    await revokeRegisteredPushToken();

    expect(repo.revoke).toHaveBeenCalledWith(TOKEN);
    expect(state()).toEqual({ userId: 'u1', status: 'revoked', token: null });
  });

  it('si el registro aún está en curso, espera a que acabe y revoca ESE token (no queda activo)', async () => {
    const registering = deferred<string>();
    repo.register.mockReturnValue(registering.promise);
    const run = registerPushToken('u1', 'Avisos');
    await Promise.resolve();

    const revoking = revokeRegisteredPushToken();
    await Promise.resolve();
    expect(repo.revoke).not.toHaveBeenCalled();
    registering.resolve('row-1');
    await Promise.all([run, revoking]);

    expect(repo.revoke).toHaveBeenCalledWith(TOKEN);
    expect(state().status).toBe('revoked');
  });

  it('si el registro en curso falla, no hay nada que revocar y no se lanza nada', async () => {
    const registering = deferred<string>();
    repo.register.mockReturnValue(registering.promise);
    const run = registerPushToken('u1', 'Avisos');
    await Promise.resolve();

    const revoking = revokeRegisteredPushToken();
    registering.reject(new AppError('network'));
    await rejection(run);
    await revoking;

    expect(repo.revoke).not.toHaveBeenCalled();
    expect(state().status).toBe('revoked');
  });

  it('un registro en curso que no acaba tampoco retiene el cierre más de REVOKE_TIMEOUT_MS', async () => {
    jest.useFakeTimers();
    const registering = deferred<string>();
    repo.register.mockReturnValue(registering.promise);
    const run = registerPushToken('u1', 'Avisos');
    await jest.advanceTimersByTimeAsync(0);

    const revoking = revokeRegisteredPushToken();
    await jest.advanceTimersByTimeAsync(REVOKE_TIMEOUT_MS);
    await revoking;

    expect(repo.revoke).not.toHaveBeenCalled();
    expect(records.some((r) => r.event === 'notifications.revoke_failed')).toBe(true);
    // El registro pendiente se termina aquí para no dejar estado suelto en el módulo para las pruebas siguientes.
    registering.resolve('row-1');
    await run;
  });

  it('revocar dos veces solo llama una al servidor', async () => {
    await registerPushToken('u1', 'Avisos');

    await revokeRegisteredPushToken();
    await revokeRegisteredPushToken();

    expect(repo.revoke).toHaveBeenCalledTimes(1);
  });

  it('si el servidor falla (sin red) no lanza, lo registra sin datos y CONSERVA el token y el estado', async () => {
    await registerPushToken('u1', 'Avisos');
    repo.revoke.mockRejectedValue(new AppError('network'));

    await expect(revokeRegisteredPushToken()).resolves.toBeUndefined();

    // El dispositivo sigue registrado en el servidor: no se dice «revoked» ni se pierde el token para reintentar.
    expect(state()).toEqual({ userId: 'u1', status: 'registered', token: TOKEN });
    const record = records.find((r) => r.event === 'notifications.revoke_failed');
    expect(record?.level).toBe('warn');
    expect(JSON.stringify(record)).not.toContain('abcdefghijklmnop');
  });

  it('no espera más de REVOKE_TIMEOUT_MS: con la red colgada, cierra la sesión igual', async () => {
    await registerPushToken('u1', 'Avisos');
    jest.useFakeTimers();
    repo.revoke.mockReturnValue(new Promise<void>(() => undefined));

    const run = revokeRegisteredPushToken();
    await jest.advanceTimersByTimeAsync(REVOKE_TIMEOUT_MS - 1);
    expect(state().status).toBe('registered');
    await jest.advanceTimersByTimeAsync(1);
    await run;

    expect(state()).toEqual({ userId: 'u1', status: 'registered', token: TOKEN });
    expect(records.some((r) => r.event === 'notifications.revoke_failed')).toBe(true);
  });

  it('tras una revocación fallida se puede repetir y entonces sí queda «revoked»', async () => {
    await registerPushToken('u1', 'Avisos');
    repo.revoke.mockRejectedValueOnce(new AppError('network'));
    await revokeRegisteredPushToken();

    await revokeRegisteredPushToken();

    expect(repo.revoke).toHaveBeenCalledTimes(2);
    expect(state()).toEqual({ userId: 'u1', status: 'revoked', token: null });
  });

  it('el tope de tiempo son tres segundos', () => {
    expect(REVOKE_TIMEOUT_MS).toBe(3000);
  });

  it('si el servidor contesta a tiempo no deja ningún temporizador vivo', async () => {
    await registerPushToken('u1', 'Avisos');
    jest.useFakeTimers();

    await revokeRegisteredPushToken();

    expect(jest.getTimerCount()).toBe(0);
  });
});
