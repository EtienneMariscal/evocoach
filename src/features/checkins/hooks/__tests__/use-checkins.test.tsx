import type { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { AppError } from '@/core/errors';
import { createTestQueryClient, QueryTestProvider } from '@/core/query/test-utils';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';

import { checkinsRepository } from '../../data/checkins-repository';
import type { CheckinTemplate, CheckinTemplateSummary, QuestionInput } from '../../domain/question';
import {
  checkinsKey,
  checkinTemplateKey,
  checkinTemplatesKey,
  useAddQuestion,
  useArchiveCheckinTemplate,
  useArchiveQuestion,
  useCheckinTemplate,
  useCheckinTemplates,
  useCreateCheckinTemplate,
  useRenameCheckinTemplate,
  useReorderQuestions,
  useReplaceQuestion,
} from '../use-checkins';

jest.mock('../../data/checkins-repository', () => ({
  checkinsRepository: {
    list: jest.fn(),
    read: jest.fn(),
    create: jest.fn(),
    rename: jest.fn(),
    archive: jest.fn(),
    addQuestion: jest.fn(),
    replaceQuestion: jest.fn(),
    archiveQuestion: jest.fn(),
    reorderQuestions: jest.fn(),
  },
}));

const repo = jest.mocked(checkinsRepository);

const PRO = 'pro-1';
const TEMPLATE_ID = 't-1';
const SUMMARY: CheckinTemplateSummary = {
  id: TEMPLATE_ID,
  name: 'Semanal',
  questionCount: 2,
  createdAt: '2026-12-01T10:00:00Z',
};
const TEMPLATE: CheckinTemplate = { id: TEMPLATE_ID, name: 'Semanal', questions: [] };
const INPUT: QuestionInput = {
  type: 'yes_no',
  label: '¿Dolor?',
  help: null,
  required: false,
  config: {},
};

let client: QueryClient;

function wrapper({ children }: { children: ReactNode }) {
  return <QueryTestProvider client={client}>{children}</QueryTestProvider>;
}

beforeEach(() => {
  client = createTestQueryClient();
  for (const fn of Object.values(repo)) {
    fn.mockReset();
  }
  repo.list.mockResolvedValue([SUMMARY]);
  repo.read.mockResolvedValue(TEMPLATE);
  repo.create.mockResolvedValue('t-new');
  repo.rename.mockResolvedValue(undefined);
  repo.archive.mockResolvedValue(undefined);
  repo.addQuestion.mockResolvedValue('q-new');
  repo.replaceQuestion.mockResolvedValue('q-new');
  repo.archiveQuestion.mockResolvedValue(undefined);
  repo.reorderQuestions.mockResolvedValue(undefined);
  useSessionStore.setState(LOADING_SESSION);
  useSessionStore.getState().applySession(fakeAuthSession(PRO));
});

afterEach(() => {
  client.clear();
  useSessionStore.setState(LOADING_SESSION);
});

describe('las claves', () => {
  it('cuelgan de la cuenta: [checkins, cuenta, recurso, …]', () => {
    expect(checkinsKey(PRO)).toEqual(['checkins', PRO]);
    expect(checkinTemplatesKey(PRO)).toEqual(['checkins', PRO, 'list']);
    expect(checkinTemplateKey(PRO, TEMPLATE_ID)).toEqual(['checkins', PRO, 'detail', TEMPLATE_ID]);
  });
});

describe('useCheckinTemplates', () => {
  it('lee la lista y la deja en su clave', async () => {
    const { result } = await renderHook(() => useCheckinTemplates(), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toEqual([SUMMARY]);
    });
    expect(repo.list).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(checkinTemplatesKey(PRO))).toEqual([SUMMARY]);
  });

  it('sin sesión no lee nada', async () => {
    useSessionStore.setState(LOADING_SESSION);

    await renderHook(() => useCheckinTemplates(), { wrapper });

    expect(repo.list).not.toHaveBeenCalled();
  });
});

describe('useCheckinTemplate', () => {
  it('lee ESE cuestionario y lo deja en su clave', async () => {
    const { result } = await renderHook(() => useCheckinTemplate(TEMPLATE_ID), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toEqual(TEMPLATE);
    });
    expect(repo.read).toHaveBeenCalledWith(TEMPLATE_ID);
    expect(client.getQueryData(checkinTemplateKey(PRO, TEMPLATE_ID))).toEqual(TEMPLATE);
  });

  it('un cuestionario que ya no está llega como null (no como error)', async () => {
    repo.read.mockResolvedValue(null);

    const { result } = await renderHook(() => useCheckinTemplate(TEMPLATE_ID), { wrapper });

    await waitFor(() => {
      expect(result.current.data).toBeNull();
    });
    expect(result.current.isError).toBe(false);
  });

  it('sin sesión no lee nada', async () => {
    useSessionStore.setState(LOADING_SESSION);

    await renderHook(() => useCheckinTemplate(TEMPLATE_ID), { wrapper });

    expect(repo.read).not.toHaveBeenCalled();
  });
});

describe('useCreateCheckinTemplate', () => {
  it('crea con la cuenta y el nombre, devuelve el id e invalida todo lo de cuestionarios', async () => {
    client.setQueryData(checkinTemplatesKey(PRO), [SUMMARY]);
    const { result } = await renderHook(() => useCreateCheckinTemplate(), { wrapper });

    let id = '';
    await act(async () => {
      id = await result.current.mutateAsync('Nuevo');
    });

    expect(repo.create).toHaveBeenCalledWith(PRO, 'Nuevo');
    expect(id).toBe('t-new');
    expect(client.getQueryState(checkinTemplatesKey(PRO))?.isInvalidated).toBe(true);
  });

  it('también invalida si falla', async () => {
    repo.create.mockRejectedValue(new AppError('server'));
    client.setQueryData(checkinTemplatesKey(PRO), [SUMMARY]);
    const { result } = await renderHook(() => useCreateCheckinTemplate(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync('Nuevo').catch(() => undefined);
    });

    expect(client.getQueryState(checkinTemplatesKey(PRO))?.isInvalidated).toBe(true);
  });

  it('sin sesión falla con auth y no escribe', async () => {
    useSessionStore.setState(LOADING_SESSION);
    const { result } = await renderHook(() => useCreateCheckinTemplate(), { wrapper });

    await act(async () => {
      await expect(result.current.mutateAsync('x')).rejects.toMatchObject({ code: 'auth' });
    });

    expect(repo.create).not.toHaveBeenCalled();
  });
});

type Case = {
  name: string;
  run: (result: {
    rename: ReturnType<typeof useRenameCheckinTemplate>;
    archive: ReturnType<typeof useArchiveCheckinTemplate>;
    add: ReturnType<typeof useAddQuestion>;
    replace: ReturnType<typeof useReplaceQuestion>;
    removeQuestion: ReturnType<typeof useArchiveQuestion>;
    reorder: ReturnType<typeof useReorderQuestions>;
  }) => Promise<unknown>;
  repo: () => jest.Mock;
  args: unknown[];
};

const CASES: readonly Case[] = [
  {
    name: 'rename',
    run: (hooks) => hooks.rename.mutateAsync('Quincenal'),
    repo: () => repo.rename as jest.Mock,
    args: [TEMPLATE_ID, 'Quincenal'],
  },
  {
    name: 'archive',
    run: (hooks) => hooks.archive.mutateAsync(),
    repo: () => repo.archive as jest.Mock,
    args: [TEMPLATE_ID],
  },
  {
    name: 'addQuestion',
    run: (hooks) => hooks.add.mutateAsync(INPUT),
    repo: () => repo.addQuestion as jest.Mock,
    args: [TEMPLATE_ID, INPUT],
  },
  {
    name: 'replaceQuestion',
    run: (hooks) => hooks.replace.mutateAsync({ ...INPUT, questionId: 'q-1' }),
    repo: () => repo.replaceQuestion as jest.Mock,
    // `questionId` va aparte: lo que se guarda es solo el contenido de la pregunta.
    args: ['q-1', INPUT],
  },
  {
    name: 'archiveQuestion',
    run: (hooks) => hooks.removeQuestion.mutateAsync('q-1'),
    repo: () => repo.archiveQuestion as jest.Mock,
    args: ['q-1'],
  },
  {
    name: 'reorderQuestions',
    run: (hooks) => hooks.reorder.mutateAsync(['b', 'a']),
    repo: () => repo.reorderQuestions as jest.Mock,
    args: [TEMPLATE_ID, ['b', 'a']],
  },
];

function useAllMutations() {
  return {
    rename: useRenameCheckinTemplate(TEMPLATE_ID),
    archive: useArchiveCheckinTemplate(TEMPLATE_ID),
    add: useAddQuestion(TEMPLATE_ID),
    replace: useReplaceQuestion(),
    removeQuestion: useArchiveQuestion(),
    reorder: useReorderQuestions(TEMPLATE_ID),
  };
}

describe.each(CASES)('la escritura $name', (current) => {
  it('llama al repositorio con lo que toca', async () => {
    const { result } = await renderHook(useAllMutations, { wrapper });

    await act(async () => {
      await current.run(result.current);
    });

    expect(current.repo()).toHaveBeenCalledTimes(1);
    expect(current.repo()).toHaveBeenCalledWith(...current.args);
  });

  it('al terminar, vuelve a leer todo lo de cuestionarios de la cuenta', async () => {
    client.setQueryData(checkinTemplatesKey(PRO), [SUMMARY]);
    client.setQueryData(checkinTemplateKey(PRO, TEMPLATE_ID), TEMPLATE);
    const { result } = await renderHook(useAllMutations, { wrapper });

    await act(async () => {
      await current.run(result.current);
    });

    expect(client.getQueryState(checkinTemplatesKey(PRO))?.isInvalidated).toBe(true);
    expect(client.getQueryState(checkinTemplateKey(PRO, TEMPLATE_ID))?.isInvalidated).toBe(true);
  });

  it('también si falla, y el fallo llega a quien llama', async () => {
    current.repo().mockRejectedValue(new AppError('conflict'));
    client.setQueryData(checkinTemplateKey(PRO, TEMPLATE_ID), TEMPLATE);
    const { result } = await renderHook(useAllMutations, { wrapper });

    await act(async () => {
      await expect(current.run(result.current)).rejects.toMatchObject({ code: 'conflict' });
    });

    expect(client.getQueryState(checkinTemplateKey(PRO, TEMPLATE_ID))?.isInvalidated).toBe(true);
  });

  it('sin sesión falla con auth y no escribe', async () => {
    useSessionStore.setState(LOADING_SESSION);
    const { result } = await renderHook(useAllMutations, { wrapper });

    await act(async () => {
      await expect(current.run(result.current)).rejects.toMatchObject({ code: 'auth' });
    });

    expect(current.repo()).not.toHaveBeenCalled();
  });
});

describe('la escritura no termina hasta releer', () => {
  it('sigue «en curso» mientras la lectura del cuestionario está pendiente', async () => {
    let finishRead: (value: CheckinTemplate) => void = () => undefined;
    // Un cuestionario abierto: con él en pantalla, invalidar lo vuelve a leer, y la lectura tarda.
    const { result } = await renderHook(
      () => ({
        template: useCheckinTemplate(TEMPLATE_ID),
        reorder: useReorderQuestions(TEMPLATE_ID),
      }),
      { wrapper },
    );
    await waitFor(() => {
      expect(result.current.template.data).toEqual(TEMPLATE);
    });
    repo.read.mockReturnValue(
      new Promise<CheckinTemplate>((resolve) => {
        finishRead = resolve;
      }),
    );

    let done = false;
    await act(async () => {
      void result.current.reorder.mutateAsync(['a']).then(() => {
        done = true;
      });
      await Promise.resolve();
    });

    expect(repo.reorderQuestions).toHaveBeenCalledTimes(1);
    expect(done).toBe(false);

    await act(async () => {
      finishRead(TEMPLATE);
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(done).toBe(true);
    });
  });
});
