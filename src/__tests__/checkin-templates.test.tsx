import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';
import { Alert } from 'react-native';

import '@/core/i18n';
import { AppError } from '@/core/errors';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { checkinsRepository } from '@/features/checkins/data/checkins-repository';
import type {
  CheckinQuestion,
  CheckinTemplate,
  CheckinTemplateSummary,
} from '@/features/checkins/domain/question';
import { clientsRepository } from '@/features/clients/data/clients-repository';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { foodsRepository } from '@/features/library/data/foods-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { renderApp } from '@/testing/render-app';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/checkins/data/checkins-repository', () => ({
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
jest.mock('@/features/library/data/foods-repository', () => ({
  foodsRepository: { search: jest.fn(), get: jest.fn(), create: jest.fn(), update: jest.fn() },
}));
jest.mock('@/features/onboarding/data/onboarding-repository', () => ({
  onboardingRepository: {
    readState: jest.fn(),
    previewInvitation: jest.fn(),
    completeOnboarding: jest.fn(),
    recordConsent: jest.fn(),
  },
}));
jest.mock('@/features/clients/data/clients-repository', () => ({
  CLIENT_LIST_LIMIT: 500,
  clientsRepository: { list: jest.fn(), get: jest.fn() },
}));

const repo = jest.mocked(checkinsRepository);
const foods = jest.mocked(foodsRepository);
const clients = jest.mocked(clientsRepository);
const onboarding = jest.mocked(onboardingRepository);

const NETWORK_TEXT = 'No hay conexión. Comprueba tu red e inténtalo de nuevo.';
const CONFLICT_TEXT = 'Esto ya ha cambiado. Actualiza e inténtalo de nuevo.';
const TEMPLATE_ID = 't1';

function summary(id: string, name: string, questionCount: number): CheckinTemplateSummary {
  return { id, name, questionCount, createdAt: '2026-12-01T10:00:00Z' };
}

function question(
  id: string,
  position: number,
  overrides: Partial<CheckinQuestion> = {},
): CheckinQuestion {
  return {
    id,
    templateId: TEMPLATE_ID,
    position,
    type: 'yes_no',
    label: `Pregunta ${id}`,
    help: null,
    required: false,
    config: {},
    ...overrides,
  };
}

const Q1 = question('q1', 0, { type: 'scale', label: '¿Cómo te has sentido?', required: true });
const Q2 = question('q2', 1, { type: 'yes_no', label: '¿Has dormido bien?' });
const Q3 = question('q3', 2, {
  type: 'number',
  label: 'Peso',
  required: true,
  config: { unit: 'kg' },
});

function template(questions: readonly CheckinQuestion[] = [Q1, Q2, Q3]): CheckinTemplate {
  return { id: TEMPLATE_ID, name: 'Semanal', questions };
}

async function openProfessional() {
  useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'professional' });
  await renderApp('/professional');
  await waitFor(() => {
    expect(screen).toHavePathname('/professional');
  });
}

/** Abre la sección «Cuestionarios» de la Biblioteca. */
async function openList() {
  await openProfessional();
  await testRouter.navigate('/professional/library');
  await fireEvent.press(await screen.findByTestId('library-section-checkins'));
}

/** Entra a una ruta de la zona (un enlace en frío a ella pierde el destino: ADR 0017). */
async function openRoute(path: string) {
  await openProfessional();
  await testRouter.navigate(path);
}

const openBuilder = () => openRoute(`/professional/checkin-template/${TEMPLATE_ID}`);
const openAddQuestion = () => openRoute(`/professional/checkin-template/${TEMPLATE_ID}/question`);
const openEditQuestion = (questionId: string) =>
  openRoute(`/professional/checkin-template/${TEMPLATE_ID}/question?questionId=${questionId}`);

type TreeNode = Exclude<ReturnType<typeof screen.toJSON>, null | unknown[]>;

/**
 * Los `title` de las cabeceras nativas del árbol de la pantalla (el stack nativo no pinta el título como texto: queda en la
 * propiedad de su cabecera). Se recorren solo los nodos y esa propiedad: serializar el árbol entero ya no vale desde que la pestaña
 * Panel (T8.3) queda montada debajo, porque sus propiedades llevan contextos de React que no se pueden convertir a JSON.
 */
function headerTitles(): string[] {
  const titles: string[] = [];
  const visit = (node: TreeNode | readonly TreeNode[] | null): void => {
    if (node === null) {
      return;
    }
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    const single = node as TreeNode;
    const title: unknown = single.props['title'];
    if (typeof title === 'string') {
      titles.push(title);
    }
    for (const child of single.children ?? []) {
      if (typeof child !== 'string') {
        visit(child);
      }
    }
  };
  visit(screen.toJSON());
  return titles;
}

function alertButtons(alert: jest.SpyInstance) {
  const buttons = alert.mock.calls.at(-1)?.[2];
  if (!Array.isArray(buttons)) {
    throw new Error('No se abrió ninguna confirmación.');
  }
  return buttons as { text: string; style?: string; onPress?: () => void }[];
}

async function confirm(alert: jest.SpyInstance) {
  await act(async () => {
    alertButtons(alert)
      .find((button) => button.style === 'destructive')
      ?.onPress?.();
  });
}

beforeEach(() => {
  mockNativeSettings();
  for (const fn of Object.values(repo)) {
    fn.mockReset();
  }
  repo.list.mockResolvedValue([]);
  repo.read.mockResolvedValue(template());
  repo.create.mockResolvedValue('t-new');
  repo.rename.mockResolvedValue(undefined);
  repo.archive.mockResolvedValue(undefined);
  repo.addQuestion.mockResolvedValue('q-new');
  repo.replaceQuestion.mockResolvedValue('q-new');
  repo.archiveQuestion.mockResolvedValue(undefined);
  repo.reorderQuestions.mockResolvedValue(undefined);
  foods.search.mockReset().mockResolvedValue([]);
  clients.list.mockReset().mockResolvedValue([]);
  clients.get.mockReset().mockResolvedValue(null);
  onboarding.readState.mockReset();
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('la lista de cuestionarios en la Biblioteca (T7.6)', () => {
  it('«Cuestionarios» es una sección más de la Biblioteca y se enseña seleccionada', async () => {
    await openList();

    expect(
      await screen.findByRole('button', { name: 'Cuestionarios, seleccionado' }),
    ).toBeOnTheScreen();
    expect(repo.list).toHaveBeenCalledTimes(1);
  });

  it('sin cuestionarios lo dice y ofrece crear el primero', async () => {
    await openList();

    expect(await screen.findByTestId('checkin-templates-empty')).toHaveTextContent(
      'Aún no tienes ningún cuestionario. Crea el primero.',
    );
    expect(screen.getByRole('button', { name: 'Nuevo cuestionario' })).toBeOnTheScreen();
  });

  it('lista cada cuestionario por nombre, con cuántas preguntas vigentes tiene', async () => {
    repo.list.mockResolvedValue([
      summary('b', 'Semanal', 3),
      summary('a', 'Mensual', 1),
      summary('c', 'Vacío', 0),
    ]);

    await openList();

    expect(await screen.findByText('3 cuestionarios')).toBeOnTheScreen();
    const rows = screen.getAllByTestId(/^checkin-template-[abc]$/);
    expect(rows.map((row) => row.props.testID)).toEqual([
      'checkin-template-a',
      'checkin-template-b',
      'checkin-template-c',
    ]);
    expect(within(rows[0]!).getByText('1 pregunta')).toBeOnTheScreen();
    expect(within(rows[1]!).getByText('3 preguntas')).toBeOnTheScreen();
    expect(within(rows[2]!).getByText('0 preguntas')).toBeOnTheScreen();
  });

  it('un único cuestionario va en singular', async () => {
    repo.list.mockResolvedValue([summary('a', 'Semanal', 2)]);

    await openList();

    expect(await screen.findByText('1 cuestionario')).toBeOnTheScreen();
  });

  it('mientras carga lo dice y no afirma que no haya nada', async () => {
    repo.list.mockReturnValue(new Promise(() => undefined));

    await openList();

    expect(await screen.findByText('Cargando los cuestionarios…')).toBeOnTheScreen();
    expect(screen.queryByTestId('checkin-templates-empty')).toBeNull();
  });

  it('si no se puede leer dice por qué, y «Reintentar» lo vuelve a pedir', async () => {
    repo.list.mockRejectedValueOnce(new AppError('forbidden'));

    await openList();

    expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
    expect(screen.queryByTestId('checkin-templates-empty')).toBeNull();
    repo.list.mockResolvedValue([summary('a', 'Semanal', 2)]);
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByTestId('checkin-template-a')).toBeOnTheScreen();
    expect(repo.list).toHaveBeenCalledTimes(2);
  });

  it('si al volver a la sección la relectura falla, la lista se queda y sale un aviso', async () => {
    repo.list.mockResolvedValueOnce([summary('a', 'Semanal', 2)]);
    await openList();
    await screen.findByTestId('checkin-template-a');
    await fireEvent.press(screen.getByTestId('library-section-foods'));
    repo.list.mockRejectedValue(new AppError('network'));

    await fireEvent.press(await screen.findByTestId('library-section-checkins'));

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(screen.getByTestId('checkin-template-a')).toBeOnTheScreen();
  });

  it('«Reintentar» del aviso de relectura vuelve a pedir la lista', async () => {
    repo.list.mockResolvedValueOnce([summary('a', 'Semanal', 2)]);
    await openList();
    await screen.findByTestId('checkin-template-a');
    await fireEvent.press(screen.getByTestId('library-section-foods'));
    repo.list.mockRejectedValue(new AppError('network'));
    await fireEvent.press(await screen.findByTestId('library-section-checkins'));
    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    repo.list.mockResolvedValue([summary('a', 'Semanal', 2), summary('b', 'Quincenal', 5)]);

    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    expect(await screen.findByTestId('checkin-template-b')).toBeOnTheScreen();
  });

  it('tocar un cuestionario abre su constructor', async () => {
    repo.list.mockResolvedValue([summary('a', 'Semanal', 2)]);
    await openList();

    const row = await screen.findByTestId('checkin-template-a');
    expect(row.props.accessibilityHint).toBe(
      'Abre el cuestionario para ver y editar sus preguntas',
    );
    await fireEvent.press(row);

    await waitFor(() => {
      expect(screen).toHavePathname('/professional/checkin-template/a');
    });
    expect(repo.read).toHaveBeenCalledWith('a');
  });

  it('«Nuevo cuestionario» abre el alta', async () => {
    await openList();

    await fireEvent.press(await screen.findByTestId('checkin-templates-new'));

    await waitFor(() => {
      expect(screen).toHavePathname('/professional/checkin-template/new');
    });
  });
});

describe('un cuestionario nuevo (T7.6)', () => {
  const nameField = () => screen.getByLabelText('Nombre del cuestionario');

  it('sin nombre no se crea nada y dice qué falta', async () => {
    await openRoute('/professional/checkin-template/new');

    await fireEvent.press(await screen.findByRole('button', { name: 'Crear cuestionario' }));

    expect(await screen.findByText('Escribe un nombre para el cuestionario.')).toBeOnTheScreen();
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('un nombre de solo espacios cuenta como vacío', async () => {
    await openRoute('/professional/checkin-template/new');
    await fireEvent.changeText(await screen.findByLabelText('Nombre del cuestionario'), '   ');

    await fireEvent.press(screen.getByRole('button', { name: 'Crear cuestionario' }));

    expect(await screen.findByText('Escribe un nombre para el cuestionario.')).toBeOnTheScreen();
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('crea con el nombre recortado y abre su constructor', async () => {
    await openRoute('/professional/checkin-template/new');
    await fireEvent.changeText(
      await screen.findByLabelText('Nombre del cuestionario'),
      '  Semanal  ',
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Crear cuestionario' }));

    await waitFor(() => {
      expect(screen).toHavePathname('/professional/checkin-template/t-new');
    });
    expect(repo.create).toHaveBeenCalledWith('pro-1', 'Semanal');
    expect(repo.create).toHaveBeenCalledTimes(1);
  });

  it('el campo admite como mucho 120 caracteres', async () => {
    await openRoute('/professional/checkin-template/new');

    expect((await screen.findByLabelText('Nombre del cuestionario')).props.maxLength).toBe(120);
  });

  it('el constructor sustituye al alta: volver atrás no lleva a un alta vacía', async () => {
    await openRoute('/professional/checkin-template/new');
    await fireEvent.changeText(await screen.findByLabelText('Nombre del cuestionario'), 'Semanal');
    await fireEvent.press(screen.getByRole('button', { name: 'Crear cuestionario' }));
    await waitFor(() => {
      expect(screen).toHavePathname('/professional/checkin-template/t-new');
    });

    await testRouter.back();

    await waitFor(() => {
      expect(screen).toHavePathname('/professional');
    });
  });

  it('si el servidor falla avisa con «Reintentar», conserva el nombre y reintenta con lo mismo', async () => {
    repo.create.mockRejectedValueOnce(new AppError('network'));
    await openRoute('/professional/checkin-template/new');
    await fireEvent.changeText(await screen.findByLabelText('Nombre del cuestionario'), 'Semanal');

    await fireEvent.press(screen.getByRole('button', { name: 'Crear cuestionario' }));

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(nameField()).toHaveDisplayValue('Semanal');
    expect(screen).toHavePathname('/professional/checkin-template/new');
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    await waitFor(() => {
      expect(screen).toHavePathname('/professional/checkin-template/t-new');
    });
    expect(repo.create).toHaveBeenCalledTimes(2);
    expect(repo.create).toHaveBeenLastCalledWith('pro-1', 'Semanal');
  });
});

describe('el constructor de un cuestionario (T7.6)', () => {
  const rowIds = () =>
    screen.getAllByTestId(/^question-q\d$/).map((row) => row.props.testID as string);

  it('enseña el nombre y las preguntas por orden, con su tipo y si son obligatorias en texto', async () => {
    repo.read.mockResolvedValue(
      template([Q3, Q1, Q2].map((q, i) => ({ ...q, position: [2, 0, 1][i]! }))),
    );

    await openBuilder();

    expect(await screen.findByTestId('checkin-template-builder')).toBeOnTheScreen();
    expect(repo.read).toHaveBeenCalledWith(TEMPLATE_ID);
    expect(
      within(screen.getByTestId('checkin-template-name-card')).getByText('Semanal'),
    ).toBeOnTheScreen();
    expect(rowIds()).toEqual(['question-q1', 'question-q2', 'question-q3']);
    expect(screen.getByText('3 preguntas')).toBeOnTheScreen();
    const first = screen.getByTestId('question-q1');
    expect(within(first).getByText('Pregunta 1 de 3')).toBeOnTheScreen();
    expect(within(first).getByText('¿Cómo te has sentido?')).toBeOnTheScreen();
    expect(within(first).getByText('Escala del 1 al 10 · Obligatoria')).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('question-q2')).getByText('Sí o no · Opcional'),
    ).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('question-q3')).getByText('Número · Obligatoria'),
    ).toBeOnTheScreen();
  });

  it('la cabecera lleva «Cuestionario» mientras se lee y el nombre del cuestionario cuando llega', async () => {
    let resolve: (value: CheckinTemplate) => void = () => undefined;
    repo.read.mockReturnValue(
      new Promise<CheckinTemplate>((done) => {
        resolve = done;
      }),
    );
    await openBuilder();
    await screen.findByText('Cargando el cuestionario…');
    // El stack nativo no pinta el título como texto: queda en la propiedad `title` de su cabecera.
    expect(headerTitles()).toContain('Cuestionario');
    expect(headerTitles()).not.toContain('Semanal');

    await act(async () => {
      resolve(template());
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(await screen.findByTestId('checkin-template-builder')).toBeOnTheScreen();
    expect(headerTitles()).toContain('Semanal');
  });

  it('sin preguntas lo dice y sigue ofreciendo añadir una', async () => {
    repo.read.mockResolvedValue(template([]));

    await openBuilder();

    expect(await screen.findByTestId('checkin-questions-empty')).toHaveTextContent(
      'Este cuestionario aún no tiene preguntas.',
    );
    expect(screen.getByTestId('checkin-question-add')).toBeOnTheScreen();
  });

  it('un cuestionario que ya no está (archivado o ajeno) lo dice, sin botones de edición', async () => {
    repo.read.mockResolvedValue(null);

    await openBuilder();

    expect(await screen.findByText('Este cuestionario ya no está')).toBeOnTheScreen();
    expect(screen.queryByTestId('checkin-question-add')).toBeNull();
    expect(screen.queryByTestId('checkin-template-archive')).toBeNull();
  });

  it('mientras carga lo dice, y si no se puede leer dice por qué y «Reintentar» lo vuelve a pedir', async () => {
    repo.read.mockRejectedValueOnce(new AppError('forbidden'));

    await openBuilder();

    expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByTestId('checkin-template-builder')).toBeOnTheScreen();
    expect(repo.read).toHaveBeenCalledTimes(2);
  });

  it('«Cargando el cuestionario…» mientras se lee', async () => {
    repo.read.mockReturnValue(new Promise(() => undefined));

    await openBuilder();

    expect(await screen.findByText('Cargando el cuestionario…')).toBeOnTheScreen();
  });

  it('si al releer tras una escritura falla, los datos siguen y sale un aviso', async () => {
    await openBuilder();
    await screen.findByTestId('checkin-template-builder');
    repo.read.mockRejectedValue(new AppError('network'));

    await fireEvent.press(screen.getByTestId('question-options-q1'));
    await fireEvent.press(screen.getByTestId('question-down-q1'));

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(screen.getByTestId('checkin-template-builder')).toBeOnTheScreen();
    expect(rowIds()).toEqual(['question-q1', 'question-q2', 'question-q3']);
  });

  describe('añadir y editar', () => {
    it('«Añadir una pregunta» abre el formulario de una pregunta nueva', async () => {
      await openBuilder();

      await fireEvent.press(await screen.findByTestId('checkin-question-add'));

      await waitFor(() => {
        expect(screen).toHavePathname(`/professional/checkin-template/${TEMPLATE_ID}/question`);
      });
      expect(screen.queryByTestId('question-edit-hint')).toBeNull();
    });

    it('«Editar» abre el formulario de ESA pregunta, con sus valores', async () => {
      await openBuilder();
      const edit = await screen.findByTestId('question-edit-q2');
      expect(edit.props.accessibilityLabel).toBe('Editar la pregunta «¿Has dormido bien?»');

      await fireEvent.press(edit);

      await waitFor(() => {
        expect(screen).toHavePathname(`/professional/checkin-template/${TEMPLATE_ID}/question`);
      });
      expect(screen).toHaveSearchParams({ id: TEMPLATE_ID, questionId: 'q2' });
      expect(await screen.findByTestId('question-edit-hint')).toBeOnTheScreen();
      expect(screen.getByLabelText('Pregunta')).toHaveDisplayValue('¿Has dormido bien?');
    });
  });

  describe('el orden', () => {
    it('las opciones de una pregunta están cerradas hasta pulsar «Opciones», y se cierran', async () => {
      await openBuilder();
      await screen.findByTestId('checkin-template-builder');
      expect(screen.queryByTestId('question-actions-q1')).toBeNull();

      await fireEvent.press(screen.getByTestId('question-options-q1'));
      expect(screen.getByTestId('question-actions-q1')).toBeOnTheScreen();
      expect(screen.getByTestId('question-options-q1').props.accessibilityLabel).toBe(
        'Cerrar las opciones de la pregunta «¿Cómo te has sentido?»',
      );
      await fireEvent.press(screen.getByTestId('question-options-q1'));

      expect(screen.queryByTestId('question-actions-q1')).toBeNull();
    });

    it('la primera no se puede subir ni la última bajar (el botón está desactivado)', async () => {
      await openBuilder();
      await screen.findByTestId('checkin-template-builder');
      await fireEvent.press(screen.getByTestId('question-options-q1'));
      await fireEvent.press(screen.getByTestId('question-options-q3'));

      expect(screen.getByTestId('question-up-q1')).toBeDisabled();
      expect(screen.getByTestId('question-down-q1')).toBeEnabled();
      expect(screen.getByTestId('question-up-q3')).toBeEnabled();
      expect(screen.getByTestId('question-down-q3')).toBeDisabled();
    });

    it('«Bajar» manda la lista COMPLETA con esa pregunta una posición más abajo', async () => {
      await openBuilder();
      await screen.findByTestId('checkin-template-builder');
      await fireEvent.press(screen.getByTestId('question-options-q1'));

      await fireEvent.press(screen.getByTestId('question-down-q1'));

      await waitFor(() => {
        expect(repo.reorderQuestions).toHaveBeenCalledWith(TEMPLATE_ID, ['q2', 'q1', 'q3']);
      });
      expect(repo.reorderQuestions).toHaveBeenCalledTimes(1);
    });

    it('«Subir» manda la lista COMPLETA con esa pregunta una posición más arriba', async () => {
      await openBuilder();
      await screen.findByTestId('checkin-template-builder');
      await fireEvent.press(screen.getByTestId('question-options-q3'));

      await fireEvent.press(screen.getByTestId('question-up-q3'));

      await waitFor(() => {
        expect(repo.reorderQuestions).toHaveBeenCalledWith(TEMPLATE_ID, ['q1', 'q3', 'q2']);
      });
    });

    it('tras mover se vuelve a leer y la lista sale en el orden nuevo', async () => {
      repo.read
        .mockResolvedValueOnce(template())
        .mockResolvedValue(template([{ ...Q2, position: 0 }, { ...Q1, position: 1 }, Q3]));
      await openBuilder();
      await screen.findByTestId('checkin-template-builder');
      await fireEvent.press(screen.getByTestId('question-options-q1'));

      await fireEvent.press(screen.getByTestId('question-down-q1'));

      await waitFor(() => {
        expect(rowIds()).toEqual(['question-q2', 'question-q1', 'question-q3']);
      });
    });

    it('si el orden ya no es el del servidor (conflicto) avisa con el texto de su código', async () => {
      repo.reorderQuestions.mockRejectedValueOnce(new AppError('conflict'));
      await openBuilder();
      await screen.findByTestId('checkin-template-builder');
      await fireEvent.press(screen.getByTestId('question-options-q1'));

      await fireEvent.press(screen.getByTestId('question-down-q1'));

      expect(await screen.findByText(CONFLICT_TEXT)).toBeOnTheScreen();
    });

    it('«Reintentar» del aviso repite el mismo movimiento', async () => {
      repo.reorderQuestions.mockRejectedValueOnce(new AppError('network'));
      await openBuilder();
      await screen.findByTestId('checkin-template-builder');
      await fireEvent.press(screen.getByTestId('question-options-q1'));
      await fireEvent.press(screen.getByTestId('question-down-q1'));
      expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();

      await fireEvent.press(
        within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
      );

      await waitFor(() => {
        expect(repo.reorderQuestions).toHaveBeenCalledTimes(2);
      });
      expect(repo.reorderQuestions).toHaveBeenLastCalledWith(TEMPLATE_ID, ['q2', 'q1', 'q3']);
    });
  });

  describe('mientras se escribe', () => {
    it('ningún otro botón del cuestionario se puede pulsar hasta que termina', async () => {
      repo.reorderQuestions.mockReturnValue(new Promise(() => undefined));
      await openBuilder();
      await screen.findByTestId('checkin-template-builder');
      await fireEvent.press(screen.getByTestId('question-options-q1'));
      await fireEvent.press(screen.getByTestId('question-options-q2'));
      expect(screen.getByTestId('question-edit-q2')).toBeEnabled();

      await fireEvent.press(screen.getByTestId('question-down-q1'));

      await waitFor(() => {
        expect(screen.getByTestId('question-edit-q2')).toBeDisabled();
      });
      expect(screen.getByTestId('question-up-q2')).toBeDisabled();
      expect(screen.getByTestId('question-down-q2')).toBeDisabled();
      expect(screen.getByTestId('question-remove-q2')).toBeDisabled();
      expect(screen.getByTestId('checkin-question-add')).toBeDisabled();
      expect(screen.getByTestId('checkin-template-archive')).toBeDisabled();
    });

    it('mientras se quita una pregunta, el resto de botones queda bloqueado', async () => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      repo.archiveQuestion.mockReturnValue(new Promise(() => undefined));
      await openBuilder();
      await screen.findByTestId('checkin-template-builder');
      expect(screen.getByTestId('question-edit-q1')).toBeEnabled();
      await fireEvent.press(screen.getByTestId('question-options-q2'));
      await fireEvent.press(screen.getByTestId('question-remove-q2'));

      await confirm(alert);

      await waitFor(() => {
        expect(screen.getByTestId('question-edit-q1')).toBeDisabled();
      });
      expect(screen.getByTestId('checkin-question-add')).toBeDisabled();
      expect(screen.getByTestId('checkin-template-archive')).toBeDisabled();
    });

    it('mientras se archiva el cuestionario, el botón sale ocupado y el resto bloqueado', async () => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      repo.archive.mockReturnValue(new Promise(() => undefined));
      await openBuilder();
      await fireEvent.press(await screen.findByTestId('checkin-template-archive'));
      expect(screen.getByTestId('question-edit-q1')).toBeEnabled();

      await confirm(alert);

      await waitFor(() => {
        expect(screen.getByTestId('checkin-template-archive')).toBeBusy();
      });
      expect(screen.getByTestId('question-edit-q1')).toBeDisabled();
      expect(screen.getByTestId('checkin-question-add')).toBeDisabled();
    });
  });

  describe('quitar una pregunta', () => {
    it('pide confirmación diciendo qué pasa con las respuestas y no quita nada todavía', async () => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      await openBuilder();
      await screen.findByTestId('checkin-template-builder');
      await fireEvent.press(screen.getByTestId('question-options-q2'));

      await fireEvent.press(screen.getByTestId('question-remove-q2'));

      expect(alert).toHaveBeenCalledTimes(1);
      expect(alert.mock.calls[0]?.[0]).toBe('¿Quitar esta pregunta?');
      expect(alert.mock.calls[0]?.[1]).toBe(
        'Dejará de aparecer en el cuestionario. Las respuestas que tus clientes ya dieron se conservan.',
      );
      const cancel = alertButtons(alert).find((button) => button.style === 'cancel');
      expect(cancel?.text).toBe('Cancelar');
      expect(cancel?.onPress).toBeUndefined();
      expect(repo.archiveQuestion).not.toHaveBeenCalled();
    });

    it('al confirmar archiva ESA pregunta y la lista se vuelve a leer', async () => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      repo.read
        .mockResolvedValueOnce(template())
        .mockResolvedValue(template([Q1, { ...Q3, position: 1 }]));
      await openBuilder();
      await screen.findByTestId('checkin-template-builder');
      await fireEvent.press(screen.getByTestId('question-options-q2'));
      await fireEvent.press(screen.getByTestId('question-remove-q2'));

      await confirm(alert);

      await waitFor(() => {
        expect(repo.archiveQuestion).toHaveBeenCalledWith('q2');
      });
      expect(repo.archiveQuestion).toHaveBeenCalledTimes(1);
      await waitFor(() => {
        expect(rowIds()).toEqual(['question-q1', 'question-q3']);
      });
      expect(screen.getByText('2 preguntas')).toBeOnTheScreen();
    });

    it('si falla avisa y «Reintentar» repite el borrado sin volver a preguntar', async () => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      repo.archiveQuestion.mockRejectedValueOnce(new AppError('network'));
      await openBuilder();
      await screen.findByTestId('checkin-template-builder');
      await fireEvent.press(screen.getByTestId('question-options-q2'));
      await fireEvent.press(screen.getByTestId('question-remove-q2'));
      await confirm(alert);
      expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();

      await fireEvent.press(
        within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
      );

      await waitFor(() => {
        expect(repo.archiveQuestion).toHaveBeenCalledTimes(2);
      });
      expect(alert).toHaveBeenCalledTimes(1);
    });
  });

  describe('el nombre', () => {
    it('«Cambiar el nombre» abre el campo con el nombre de ahora, y «Cancelar» lo cierra sin guardar', async () => {
      await openBuilder();
      await fireEvent.press(await screen.findByTestId('checkin-template-rename-open'));

      expect(screen.getByLabelText('Nombre del cuestionario')).toHaveDisplayValue('Semanal');
      await fireEvent.changeText(screen.getByLabelText('Nombre del cuestionario'), 'Otro');
      await fireEvent.press(screen.getByTestId('checkin-template-rename-cancel'));

      expect(screen.queryByTestId('checkin-template-rename-field')).toBeNull();
      expect(repo.rename).not.toHaveBeenCalled();
      await fireEvent.press(screen.getByTestId('checkin-template-rename-open'));
      expect(screen.getByLabelText('Nombre del cuestionario')).toHaveDisplayValue('Semanal');
    });

    it('el campo admite como mucho 120 caracteres', async () => {
      await openBuilder();
      await fireEvent.press(await screen.findByTestId('checkin-template-rename-open'));

      expect(screen.getByLabelText('Nombre del cuestionario').props.maxLength).toBe(120);
    });

    it('guarda el nombre recortado y cierra el campo', async () => {
      await openBuilder();
      await fireEvent.press(await screen.findByTestId('checkin-template-rename-open'));
      await fireEvent.changeText(screen.getByLabelText('Nombre del cuestionario'), '  Quincenal ');

      await fireEvent.press(screen.getByTestId('checkin-template-rename-save'));

      await waitFor(() => {
        expect(repo.rename).toHaveBeenCalledWith(TEMPLATE_ID, 'Quincenal');
      });
      await waitFor(() => {
        expect(screen.queryByTestId('checkin-template-rename-field')).toBeNull();
      });
    });

    it('un nombre vacío no se guarda y dice qué falta', async () => {
      await openBuilder();
      await fireEvent.press(await screen.findByTestId('checkin-template-rename-open'));
      await fireEvent.changeText(screen.getByLabelText('Nombre del cuestionario'), '');

      await fireEvent.press(screen.getByTestId('checkin-template-rename-save'));

      expect(await screen.findByText('Escribe un nombre para el cuestionario.')).toBeOnTheScreen();
      expect(repo.rename).not.toHaveBeenCalled();
    });

    it('mientras se guarda, «Cancelar» está bloqueado', async () => {
      repo.rename.mockReturnValue(new Promise(() => undefined));
      await openBuilder();
      await fireEvent.press(await screen.findByTestId('checkin-template-rename-open'));
      await fireEvent.changeText(screen.getByLabelText('Nombre del cuestionario'), 'Quincenal');

      await fireEvent.press(screen.getByTestId('checkin-template-rename-save'));

      await waitFor(() => {
        expect(screen.getByTestId('checkin-template-rename-cancel')).toBeDisabled();
      });
    });

    it('si falla deja el campo abierto con lo escrito y «Reintentar» lo guarda otra vez', async () => {
      repo.rename.mockRejectedValueOnce(new AppError('network'));
      await openBuilder();
      await fireEvent.press(await screen.findByTestId('checkin-template-rename-open'));
      await fireEvent.changeText(screen.getByLabelText('Nombre del cuestionario'), 'Quincenal');

      await fireEvent.press(screen.getByTestId('checkin-template-rename-save'));

      expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
      expect(screen.getByLabelText('Nombre del cuestionario')).toHaveDisplayValue('Quincenal');
      await fireEvent.press(
        within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
      );

      await waitFor(() => {
        expect(repo.rename).toHaveBeenCalledTimes(2);
      });
      expect(repo.rename).toHaveBeenLastCalledWith(TEMPLATE_ID, 'Quincenal');
    });
  });

  describe('archivar el cuestionario', () => {
    it('pide confirmación y no archiva nada todavía', async () => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      await openBuilder();

      await fireEvent.press(await screen.findByTestId('checkin-template-archive'));

      expect(alert.mock.calls[0]?.[0]).toBe('¿Archivar este cuestionario?');
      expect(alert.mock.calls[0]?.[1]).toBe(
        'Dejará de aparecer en tu lista y los clientes que lo tengan asignado dejarán de recibir su check-in. Lo que ya respondieron con él se conserva.',
      );
      expect(repo.archive).not.toHaveBeenCalled();
    });

    it('al confirmar lo archiva y vuelve atrás', async () => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      await openBuilder();
      await fireEvent.press(await screen.findByTestId('checkin-template-archive'));

      await confirm(alert);

      await waitFor(() => {
        expect(repo.archive).toHaveBeenCalledWith(TEMPLATE_ID);
      });
      await waitFor(() => {
        expect(screen).toHavePathname('/professional');
      });
    });

    it('si falla se queda en la pantalla, avisa y «Reintentar» lo archiva otra vez', async () => {
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      repo.archive.mockRejectedValueOnce(new AppError('network'));
      await openBuilder();
      await fireEvent.press(await screen.findByTestId('checkin-template-archive'));
      await confirm(alert);

      expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
      expect(screen).toHavePathname(`/professional/checkin-template/${TEMPLATE_ID}`);
      await fireEvent.press(
        within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
      );

      await waitFor(() => {
        expect(repo.archive).toHaveBeenCalledTimes(2);
      });
    });
  });
});

describe('el formulario de una pregunta (T7.6)', () => {
  const labelField = () => screen.getByLabelText('Pregunta');
  const save = () => screen.getByTestId('question-save');

  async function chooseType(type: string) {
    await fireEvent.press(await screen.findByTestId(`question-type-${type}`));
  }

  it('sin tipo ni texto no guarda nada y dice qué falta en cada campo', async () => {
    await openAddQuestion();

    await fireEvent.press(await screen.findByTestId('question-save'));

    expect(await screen.findByText('Elige el tipo de pregunta.')).toBeOnTheScreen();
    expect(screen.getByText('Escribe la pregunta.')).toBeOnTheScreen();
    expect(repo.addQuestion).not.toHaveBeenCalled();
  });

  it('ofrece los seis tipos como un grupo de opciones excluyentes, cada uno con su explicación', async () => {
    await openAddQuestion();

    await screen.findByTestId('question-type');
    for (const [type, name] of [
      ['scale', 'Escala del 1 al 10'],
      ['number', 'Número'],
      ['yes_no', 'Sí o no'],
      ['single_choice', 'Una opción'],
      ['multi_choice', 'Varias opciones'],
      ['text', 'Texto libre'],
    ] as const) {
      expect(within(screen.getByTestId(`question-type-${type}`)).getByText(name)).toBeOnTheScreen();
    }
    expect(screen.getByText('Responde sí o no.')).toBeOnTheScreen();
    await chooseType('yes_no');
    expect(screen.getByTestId('question-type-yes_no')).toBeChecked();
    expect(screen.getByTestId('question-type-text')).not.toBeChecked();
    await chooseType('text');
    expect(screen.getByTestId('question-type-text')).toBeChecked();
    expect(screen.getByTestId('question-type-yes_no')).not.toBeChecked();
  });

  it('añade una pregunta de sí o no con su texto, la ayuda recortada y la obligatoriedad, y vuelve', async () => {
    await openAddQuestion();
    await chooseType('yes_no');
    await fireEvent.changeText(labelField(), '  ¿Has tenido dolor?  ');
    await fireEvent.changeText(screen.getByLabelText('Ayuda (opcional)'), ' Cualquier zona ');
    await fireEvent.press(screen.getByTestId('question-required'));

    await fireEvent.press(save());

    await waitFor(() => {
      expect(repo.addQuestion).toHaveBeenCalledWith(TEMPLATE_ID, {
        type: 'yes_no',
        label: '¿Has tenido dolor?',
        help: 'Cualquier zona',
        required: true,
        config: {},
      });
    });
    expect(repo.addQuestion).toHaveBeenCalledTimes(1);
    expect(repo.replaceQuestion).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(screen).toHavePathname('/professional');
    });
  });

  it('el texto de la pregunta admite 200 caracteres y la ayuda 500', async () => {
    await openAddQuestion();

    expect((await screen.findByLabelText('Pregunta')).props.maxLength).toBe(200);
    expect(screen.getByLabelText('Ayuda (opcional)').props.maxLength).toBe(500);
  });

  it('mientras se añade, el botón sale ocupado y no se envía dos veces', async () => {
    repo.addQuestion.mockReturnValue(new Promise(() => undefined));
    await openAddQuestion();
    await chooseType('yes_no');
    await fireEvent.changeText(labelField(), '¿Dolor?');
    expect(save()).not.toBeBusy();

    await fireEvent.press(save());

    await waitFor(() => {
      expect(save()).toBeBusy();
    });
    await fireEvent.press(save());
    expect(repo.addQuestion).toHaveBeenCalledTimes(1);
  });

  it('por defecto la pregunta es opcional y sin ayuda', async () => {
    await openAddQuestion();
    await chooseType('scale');
    await fireEvent.changeText(labelField(), '¿Energía?');

    await fireEvent.press(save());

    await waitFor(() => {
      expect(repo.addQuestion).toHaveBeenCalledWith(TEMPLATE_ID, {
        type: 'scale',
        label: '¿Energía?',
        help: null,
        required: false,
        config: {},
      });
    });
  });

  it('solo un número enseña mínimo, máximo, paso y unidad, y los guarda con coma decimal', async () => {
    await openAddQuestion();
    await screen.findByTestId('question-type');
    expect(screen.queryByTestId('question-min')).toBeNull();
    await chooseType('number');
    expect(screen.getByTestId('question-min')).toBeOnTheScreen();
    expect(screen.getByTestId('question-max')).toBeOnTheScreen();
    expect(screen.getByTestId('question-step')).toBeOnTheScreen();
    expect(screen.getByTestId('question-unit')).toBeOnTheScreen();
    // El teclado con coma decimal (es-ES) para los números, no el de texto.
    expect(screen.getByTestId('question-min').props.keyboardType).toBe('decimal-pad');
    expect(screen.getByTestId('question-max').props.keyboardType).toBe('decimal-pad');
    expect(screen.getByTestId('question-step').props.keyboardType).toBe('decimal-pad');
    expect(screen.getByTestId('question-unit').props.maxLength).toBe(20);
    expect(screen.queryByTestId('question-options')).toBeNull();
    expect(screen.queryByTestId('question-max-length')).toBeNull();
    await fireEvent.changeText(labelField(), 'Peso');
    await fireEvent.changeText(screen.getByTestId('question-min'), '40');
    await fireEvent.changeText(screen.getByTestId('question-max'), '200,5');
    await fireEvent.changeText(screen.getByTestId('question-step'), '0,1');
    await fireEvent.changeText(screen.getByTestId('question-unit'), ' kg ');

    await fireEvent.press(save());

    await waitFor(() => {
      expect(repo.addQuestion).toHaveBeenCalledWith(TEMPLATE_ID, {
        type: 'number',
        label: 'Peso',
        help: null,
        required: false,
        config: { min: 40, max: 200.5, step: 0.1, unit: 'kg' },
      });
    });
  });

  it('un máximo menor que el mínimo se rechaza en el campo del máximo', async () => {
    await openAddQuestion();
    await chooseType('number');
    await fireEvent.changeText(labelField(), 'Peso');
    await fireEvent.changeText(screen.getByTestId('question-min'), '80');
    await fireEvent.changeText(screen.getByTestId('question-max'), '40');

    await fireEvent.press(save());

    expect(
      await screen.findByText('El máximo no puede ser menor que el mínimo.'),
    ).toBeOnTheScreen();
    expect(repo.addQuestion).not.toHaveBeenCalled();
  });

  it('un mínimo que no es un número se rechaza', async () => {
    await openAddQuestion();
    await chooseType('number');
    await fireEvent.changeText(labelField(), 'Peso');
    await fireEvent.changeText(screen.getByTestId('question-min'), 'abc');

    await fireEvent.press(save());

    expect(
      await screen.findByText('El mínimo tiene que ser un número (hasta dos decimales).'),
    ).toBeOnTheScreen();
    expect(repo.addQuestion).not.toHaveBeenCalled();
  });

  it.each([['single_choice'], ['multi_choice']])(
    'una pregunta de tipo %s pide las opciones, una por línea, y las guarda sin líneas vacías',
    async (type) => {
      await openAddQuestion();
      await chooseType(type);
      expect(screen.getByTestId('question-options')).toBeOnTheScreen();
      expect(screen.queryByTestId('question-min')).toBeNull();
      await fireEvent.changeText(labelField(), '¿Dónde entrenas?');
      await fireEvent.changeText(
        screen.getByTestId('question-options'),
        'Casa\n\n  Gimnasio \nParque',
      );

      await fireEvent.press(save());

      await waitFor(() => {
        expect(repo.addQuestion).toHaveBeenCalledWith(TEMPLATE_ID, {
          type,
          label: '¿Dónde entrenas?',
          help: null,
          required: false,
          config: { options: ['Casa', 'Gimnasio', 'Parque'] },
        });
      });
    },
  );

  it('con una sola opción o con opciones repetidas no guarda y lo dice', async () => {
    await openAddQuestion();
    await chooseType('single_choice');
    await fireEvent.changeText(labelField(), '¿Dónde?');
    await fireEvent.changeText(screen.getByTestId('question-options'), 'Casa');

    await fireEvent.press(save());

    expect(
      await screen.findByText('Escribe al menos dos opciones, una por línea.'),
    ).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByTestId('question-options'), 'Casa\n Casa ');
    await fireEvent.press(save());

    expect(await screen.findByText('Hay opciones repetidas.')).toBeOnTheScreen();
    expect(repo.addQuestion).not.toHaveBeenCalled();
  });

  it('un texto libre admite un máximo de caracteres opcional', async () => {
    await openAddQuestion();
    await chooseType('text');
    expect(screen.getByTestId('question-max-length')).toBeOnTheScreen();
    expect(screen.getByTestId('question-max-length').props.keyboardType).toBe('number-pad');
    await fireEvent.changeText(labelField(), 'Comentarios');
    await fireEvent.changeText(screen.getByTestId('question-max-length'), '500');

    await fireEvent.press(save());

    await waitFor(() => {
      expect(repo.addQuestion).toHaveBeenCalledWith(TEMPLATE_ID, {
        type: 'text',
        label: 'Comentarios',
        help: null,
        required: false,
        config: { max_length: 500 },
      });
    });
  });

  it('un máximo de caracteres fuera de rango se rechaza', async () => {
    await openAddQuestion();
    await chooseType('text');
    await fireEvent.changeText(labelField(), 'Comentarios');
    await fireEvent.changeText(screen.getByTestId('question-max-length'), '5000');

    await fireEvent.press(save());

    expect(
      await screen.findByText('El máximo tiene que ser un número entero de 1 a 2000.'),
    ).toBeOnTheScreen();
    expect(repo.addQuestion).not.toHaveBeenCalled();
  });

  it('al cambiar de tipo los campos del tipo anterior no se guardan', async () => {
    await openAddQuestion();
    await chooseType('number');
    await fireEvent.changeText(labelField(), 'Peso');
    await fireEvent.changeText(screen.getByTestId('question-unit'), 'kg');
    await chooseType('scale');
    expect(screen.queryByTestId('question-unit')).toBeNull();

    await fireEvent.press(save());

    await waitFor(() => {
      expect(repo.addQuestion).toHaveBeenCalledWith(TEMPLATE_ID, {
        type: 'scale',
        label: 'Peso',
        help: null,
        required: false,
        config: {},
      });
    });
  });

  it('si el servidor falla avisa, deja lo escrito y «Reintentar» guarda lo mismo', async () => {
    repo.addQuestion.mockRejectedValueOnce(new AppError('network'));
    await openAddQuestion();
    await chooseType('yes_no');
    await fireEvent.changeText(labelField(), '¿Dolor?');

    await fireEvent.press(save());

    expect(await screen.findByText(NETWORK_TEXT)).toBeOnTheScreen();
    expect(labelField()).toHaveDisplayValue('¿Dolor?');
    expect(screen).toHavePathname(`/professional/checkin-template/${TEMPLATE_ID}/question`);
    await fireEvent.press(
      within(screen.getByTestId('toast')).getByRole('button', { name: 'Reintentar' }),
    );

    await waitFor(() => {
      expect(repo.addQuestion).toHaveBeenCalledTimes(2);
    });
    expect(repo.addQuestion).toHaveBeenLastCalledWith(TEMPLATE_ID, {
      type: 'yes_no',
      label: '¿Dolor?',
      help: null,
      required: false,
      config: {},
    });
  });

  it('un cuestionario que ya no está lo dice en vez de enseñar el formulario', async () => {
    repo.read.mockResolvedValue(null);

    await openAddQuestion();

    expect(await screen.findByTestId('question-template-not-found')).toBeOnTheScreen();
    expect(screen.queryByTestId('question-save')).toBeNull();
  });

  it('mientras carga lo dice, y si falla dice por qué y «Reintentar» lo vuelve a pedir', async () => {
    repo.read.mockRejectedValueOnce(new AppError('forbidden'));

    await openAddQuestion();

    expect(await screen.findByText('No tienes permiso para hacer esto.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByTestId('question-save')).toBeOnTheScreen();
  });

  describe('editar una pregunta', () => {
    it('abre con sus valores y dice que al guardar la anterior se archiva', async () => {
      repo.read.mockResolvedValue(
        template([
          Q1,
          question('q9', 1, {
            type: 'number',
            label: 'Peso',
            help: 'En ayunas',
            required: true,
            config: { min: 40, max: 200.5, step: 0.5, unit: 'kg' },
          }),
        ]),
      );

      await openEditQuestion('q9');

      expect(await screen.findByTestId('question-edit-hint')).toHaveTextContent(
        'Al guardar, la pregunta anterior se archiva y se crea esta en su lugar. Las respuestas que tus clientes ya dieron se conservan.',
      );
      expect(labelField()).toHaveDisplayValue('Peso');
      expect(screen.getByLabelText('Ayuda (opcional)')).toHaveDisplayValue('En ayunas');
      expect(screen.getByTestId('question-type-number')).toBeChecked();
      expect(screen.getByTestId('question-min')).toHaveDisplayValue('40');
      expect(screen.getByTestId('question-max')).toHaveDisplayValue('200,5');
      expect(screen.getByTestId('question-step')).toHaveDisplayValue('0,5');
      expect(screen.getByTestId('question-unit')).toHaveDisplayValue('kg');
      expect(screen.getByTestId('question-required')).toBeChecked();
      expect(screen.getByRole('button', { name: 'Guardar los cambios' })).toBeOnTheScreen();
    });

    it('guardar SUSTITUYE la pregunta (no añade otra) con lo nuevo y vuelve', async () => {
      await openEditQuestion('q2');
      await screen.findByTestId('question-edit-hint');
      await fireEvent.changeText(labelField(), '¿Has dormido más de 7 horas?');
      await fireEvent.press(screen.getByTestId('question-required'));

      await fireEvent.press(save());

      await waitFor(() => {
        expect(repo.replaceQuestion).toHaveBeenCalledWith('q2', {
          type: 'yes_no',
          label: '¿Has dormido más de 7 horas?',
          help: null,
          required: true,
          config: {},
        });
      });
      expect(repo.replaceQuestion).toHaveBeenCalledTimes(1);
      expect(repo.addQuestion).not.toHaveBeenCalled();
      await waitFor(() => {
        expect(screen).toHavePathname('/professional');
      });
    });

    it('se puede cambiar el tipo de la pregunta al editarla', async () => {
      await openEditQuestion('q2');
      await screen.findByTestId('question-edit-hint');

      await chooseType('text');
      await fireEvent.press(save());

      await waitFor(() => {
        expect(repo.replaceQuestion).toHaveBeenCalledWith('q2', {
          type: 'text',
          label: '¿Has dormido bien?',
          help: null,
          required: false,
          config: {},
        });
      });
    });

    it('una pregunta que ya no está (otro dispositivo) lo dice, sin formulario', async () => {
      await openEditQuestion('q-borrada');

      expect(await screen.findByTestId('question-not-found')).toBeOnTheScreen();
      expect(screen.getByText('Esta pregunta ya no está')).toBeOnTheScreen();
      expect(screen.queryByTestId('question-save')).toBeNull();
    });

    it('si falla con conflicto (otro la editó antes) avisa y el formulario conserva lo escrito aunque se relea sin ella', async () => {
      repo.replaceQuestion.mockRejectedValueOnce(new AppError('conflict'));
      await openEditQuestion('q2');
      await screen.findByTestId('question-edit-hint');
      await fireEvent.changeText(labelField(), 'Texto nuevo');
      // Al fallar se vuelve a leer, y el cuestionario ya no trae esa pregunta (la sustituyó otra).
      repo.read.mockResolvedValue(template([Q1, Q3]));

      await fireEvent.press(save());

      expect(await screen.findByText(CONFLICT_TEXT)).toBeOnTheScreen();
      await waitFor(() => {
        expect(repo.read).toHaveBeenCalledTimes(2);
      });
      // La relectura llega a la pantalla en el turno siguiente: sin esperarlo, esta comprobación pasaría aunque el formulario se cambiara.
      await act(async () => {
        await jest.advanceTimersByTimeAsync(0);
      });
      expect(screen.queryByTestId('question-not-found')).toBeNull();
      expect(labelField()).toHaveDisplayValue('Texto nuevo');
    });

    it('mientras se sustituye, el botón sale ocupado', async () => {
      repo.replaceQuestion.mockReturnValue(new Promise(() => undefined));
      await openEditQuestion('q2');
      await screen.findByTestId('question-edit-hint');
      expect(save()).not.toBeBusy();

      await fireEvent.press(save());

      await waitFor(() => {
        expect(save()).toBeBusy();
      });
    });
  });
});
