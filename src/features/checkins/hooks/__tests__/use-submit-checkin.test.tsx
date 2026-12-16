import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError } from '@/core/errors';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { clientCheckinRepository } from '../../data/client-checkin-repository';
import type { Answer } from '../../domain/answers';
import type { PendingCheckin } from '../../domain/pending-checkin';
import { readCheckinDraft, saveCheckinDraft } from '../checkin-draft';
import { pendingCheckinKey } from '../use-checkins';
import { useSubmitCheckin } from '../use-submit-checkin';

jest.mock('../../data/client-checkin-repository', () => ({
  clientCheckinRepository: { pending: jest.fn(), submit: jest.fn() },
}));
const repo = jest.mocked(clientCheckinRepository);

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryTestProvider client={client}>{children}</QueryTestProvider>
);

const CHECKIN: PendingCheckin = {
  id: 'c-1',
  dueOn: '2026-12-14',
  templateId: 't-1',
  questions: [],
};
const ANSWERS: readonly Answer[] = [
  { questionId: 'q-1', value: 8 },
  { questionId: 'q-2', value: ['A'] },
];

beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2026-12-14T09:30:00.000Z') });
  client = createTestQueryClient();
  repo.submit.mockReset().mockResolvedValue(undefined);
  useSessionStore.setState(LOADING_SESSION);
  useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
  client.setQueryData(pendingCheckinKey('cli-1'), CHECKIN);
  saveCheckinDraft(client, 'cli-1', 'c-1', { 'q-1': 8 });
});

afterEach(() => {
  jest.useRealTimers();
  onlineManager.setOnline(true);
});

describe('useSubmitCheckin', () => {
  it('guarda el envío en la cola con la cuenta, el check-in, las respuestas y la hora del toque', async () => {
    const { result } = await renderHook(() => useSubmitCheckin(), { wrapper });

    await act(async () => {
      await result.current.submit({ checkin: CHECKIN, answers: ANSWERS });
    });

    expect(repo.submit).toHaveBeenCalledTimes(1);
    expect(repo.submit).toHaveBeenCalledWith({
      clientId: 'cli-1',
      checkinId: 'c-1',
      answers: ANSWERS,
      submittedAt: '2026-12-14T09:30:00.000Z',
    });
  });

  it('al guardarlo, el check-in deja de estar pendiente y el borrador se borra', async () => {
    const { result } = await renderHook(() => useSubmitCheckin(), { wrapper });

    await act(async () => {
      await result.current.submit({ checkin: CHECKIN, answers: ANSWERS });
    });

    expect(client.getQueryData(pendingCheckinKey('cli-1'))).toBeNull();
    expect(readCheckinDraft(client, 'cli-1', 'c-1')).toBeNull();
  });

  it('si la caché ya trae otro check-in más reciente, ese se queda pendiente (solo se borra el borrador)', async () => {
    const newer: PendingCheckin = { ...CHECKIN, id: 'c-2', dueOn: '2026-12-21' };
    client.setQueryData(pendingCheckinKey('cli-1'), newer);
    const { result } = await renderHook(() => useSubmitCheckin(), { wrapper });

    await act(async () => {
      await result.current.submit({ checkin: CHECKIN, answers: ANSWERS });
    });

    expect(client.getQueryData(pendingCheckinKey('cli-1'))).toEqual(newer);
    expect(readCheckinDraft(client, 'cli-1', 'c-1')).toBeNull();
  });

  it('sin nada en la caché (aún no se había leído) tampoco inventa un «ninguno»', async () => {
    client.removeQueries({ queryKey: pendingCheckinKey('cli-1') });
    const { result } = await renderHook(() => useSubmitCheckin(), { wrapper });

    await act(async () => {
      await result.current.submit({ checkin: CHECKIN, answers: ANSWERS });
    });

    expect(client.getQueryData(pendingCheckinKey('cli-1'))).toBeUndefined();
  });

  it('no se relee el check-in al terminar (el servidor aún lo tiene pendiente)', async () => {
    const { result } = await renderHook(() => useSubmitCheckin(), { wrapper });

    await act(async () => {
      await result.current.submit({ checkin: CHECKIN, answers: ANSWERS });
    });

    expect(repo.pending).not.toHaveBeenCalled();
  });

  it('cancela la lectura que hubiera en curso: traería el check-in como pendiente y lo pisaría', async () => {
    let finishRead: (value: PendingCheckin | null) => void = () => undefined;
    const read = client.fetchQuery({
      queryKey: pendingCheckinKey('cli-1'),
      queryFn: () =>
        new Promise<PendingCheckin | null>((resolve) => {
          finishRead = resolve;
        }),
      staleTime: 0,
    });
    const { result } = await renderHook(() => useSubmitCheckin(), { wrapper });

    await act(async () => {
      await result.current.submit({ checkin: CHECKIN, answers: ANSWERS });
    });
    finishRead(CHECKIN);
    await read.catch(() => undefined);

    expect(client.getQueryData(pendingCheckinKey('cli-1'))).toBeNull();
  });

  it('si no se pudo guardar lanza el fallo y deja el formulario y el borrador como estaban', async () => {
    repo.submit.mockRejectedValue(new AppError('local_storage'));
    const { result } = await renderHook(() => useSubmitCheckin(), { wrapper });

    let failure: unknown;
    await act(async () => {
      failure = await result.current
        .submit({ checkin: CHECKIN, answers: ANSWERS })
        .catch((error: unknown) => error);
    });

    expect(failure).toBeInstanceOf(AppError);
    expect((failure as AppError).code).toBe('local_storage');
    expect(client.getQueryData(pendingCheckinKey('cli-1'))).toEqual(CHECKIN);
    expect(readCheckinDraft(client, 'cli-1', 'c-1')).toEqual({ 'q-1': 8 });
  });

  it('sin sesión lanza `auth` y no guarda nada', async () => {
    useSessionStore.setState(LOADING_SESSION);
    const { result } = await renderHook(() => useSubmitCheckin(), { wrapper });

    let failure: unknown;
    await act(async () => {
      failure = await result.current
        .submit({ checkin: CHECKIN, answers: ANSWERS })
        .catch((error: unknown) => error);
    });

    expect((failure as AppError).code).toBe('auth');
    expect(repo.submit).not.toHaveBeenCalled();
    expect(client.getQueryData(pendingCheckinKey('cli-1'))).toEqual(CHECKIN);
  });

  it('guardar en la cola es local: sin red no se queda en pausa', async () => {
    onlineManager.setOnline(false);
    const { result } = await renderHook(() => useSubmitCheckin(), { wrapper });

    await act(async () => {
      await result.current.submit({ checkin: CHECKIN, answers: ANSWERS });
    });

    expect(repo.submit).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(pendingCheckinKey('cli-1'))).toBeNull();
  });

  it('`isPending` dice que hay un guardado en curso', async () => {
    let finish: () => void = () => undefined;
    repo.submit.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    const { result } = await renderHook(() => useSubmitCheckin(), { wrapper });
    expect(result.current.isPending).toBe(false);

    let sending: Promise<void> = Promise.resolve();
    await act(async () => {
      sending = result.current.submit({ checkin: CHECKIN, answers: ANSWERS });
      // El aviso a la pantalla se reparte en un temporizador de 0 ms (timers falsos en esta prueba).
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(result.current.isPending).toBe(true);

    await act(async () => {
      finish();
      await sending;
      await jest.advanceTimersByTimeAsync(0);
    });
    expect(result.current.isPending).toBe(false);
  });
});
