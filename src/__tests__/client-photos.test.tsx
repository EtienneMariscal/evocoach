import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';
import { StyleSheet } from 'react-native';

import '@/core/i18n';
// Se cargan aquí las secciones de `tracking`, `workouts` y `photos` (la pestaña «Progreso» y las pantallas de fotos las usan): con la
// caché de Jest fría la primera prueba que llegara a ellas pasaría de los 5 s.
import '@/features/tracking';
import '@/features/workouts';
import '@/features/photos';
import { AppError } from '@/core/errors';
import errorsTexts from '@/core/i18n/locales/es/errors.json';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { clientsRepository } from '@/features/clients/data/clients-repository';
import type { ClientSummary } from '@/features/clients/domain/client-list';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { photoAccessRepository } from '@/features/photos/data/photo-access-repository';
import { photosRepository } from '@/features/photos/data/photos-repository';
import type { ProgressPhoto } from '@/features/photos/domain/photo-gallery';
import type { PhotoPose } from '@/features/photos/domain/photo-rules';
import { plansRepository } from '@/features/plans/data/plans-repository';
import { bodyMeasurementsRepository } from '@/features/tracking/data/body-measurements-repository';
import { workoutSessionsRepository } from '@/features/workouts/data/workout-sessions-repository';
import { renderApp } from '@/testing/render-app';
import { captureBlocks } from '@/testing/screen-capture';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/clients/data/clients-repository', () => ({
  CLIENT_LIST_LIMIT: 500,
  clientsRepository: { list: jest.fn(), get: jest.fn() },
}));
jest.mock('@/features/plans/data/plans-repository', () => ({
  plansRepository: { list: jest.fn(), create: jest.fn() },
}));
jest.mock('@/features/tracking/data/body-measurements-repository', () => ({
  WEIGHT_HISTORY_LIMIT: 400,
  bodyMeasurementsRepository: {
    weightHistory: jest.fn(),
    saveWeight: jest.fn(),
    measurementHistory: jest.fn(),
    saveMeasurement: jest.fn(),
  },
}));
jest.mock('@/features/workouts/data/workout-sessions-repository', () => ({
  workoutSessionsRepository: { history: jest.fn() },
}));
jest.mock('@/features/onboarding/data/onboarding-repository', () => ({
  onboardingRepository: {
    readState: jest.fn(),
    previewInvitation: jest.fn(),
    completeOnboarding: jest.fn(),
    recordConsent: jest.fn(),
  },
}));
jest.mock('@/features/photos/data/photos-repository', () => ({
  photosRepository: { save: jest.fn(), list: jest.fn(), signedUrl: jest.fn(), remove: jest.fn() },
}));
jest.mock('@/features/photos/data/photo-access-repository', () => ({
  photoAccessRepository: { signedUrl: jest.fn() },
}));

const clients = jest.mocked(clientsRepository);
const plans = jest.mocked(plansRepository);
const body = jest.mocked(bodyMeasurementsRepository);
const sessions = jest.mocked(workoutSessionsRepository);
const onboarding = jest.mocked(onboardingRepository);
const photos = jest.mocked(photosRepository);
const access = jest.mocked(photoAccessRepository);

const CLIENT = 'cli-1';
const ANA: ClientSummary = {
  linkId: 'link-1',
  clientId: CLIENT,
  fullName: 'Ana Pérez',
  startedAt: '2026-12-01T10:00:00Z',
};

function photo(id: string, localDate: string, pose: PhotoPose = 'front'): ProgressPhoto {
  return {
    id,
    localDate,
    pose,
    storagePath: `${CLIENT}/${id}.jpg`,
    width: 1200,
    height: 1600,
    sizeBytes: 412_000,
  };
}

const OLDEST = photo('p-1', '2026-10-01');
const MIDDLE = photo('p-2', '2026-11-01');
const NEWEST = photo('p-3', '2026-12-01');
const SIDE = photo('p-4', '2026-11-15', 'side');
/** Lo que devuelve el servidor: la más reciente primero. */
const ALL = [NEWEST, SIDE, MIDDLE, OLDEST];

/** La URL que firma `photo-access`: lleva el id de la foto, para ver cuál se pidió. */
const urlFor = (photoId: string, n = 1) =>
  `https://storage.test/sign/${photoId}?token=firma-${String(n)}`;

/** La URL que lleva una imagen de `expo-image` (su `source` llega al componente nativo como una lista). */
function uriOf(image: { props: { source?: unknown } }): string | undefined {
  const source = image.props.source;
  const first = (Array.isArray(source) ? source[0] : source) as { uri?: string } | undefined;
  return first?.uri;
}

async function signInAsProfessional() {
  useSessionStore.getState().applySession(fakeAuthSession('pro-1'));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'professional' });
  await renderApp('/professional');
  await waitFor(() => {
    expect(screen).toHavePathname('/professional');
  });
}

/** La lista de fotos del cliente, como la vería un profesional con el alta completa. */
async function openPhotos() {
  await signInAsProfessional();
  // Un enlace en frío a una ruta de la zona pierde el destino (ADR 0017): se entra primero y se navega después.
  await testRouter.navigate(`/professional/client/${CLIENT}/photos`);
  await screen.findByTestId('client-photos-list');
}

async function openViewer(photoId: string) {
  await fireEvent.press(await screen.findByTestId(`client-photo-row-${photoId}`));
  await waitFor(() => {
    expect(screen).toHavePathname(`/professional/client/${CLIENT}/photos/${photoId}`);
  });
}

/** La imagen del visor, ya con su URL (mientras llega, el mismo `testID` es el hueco de «cargando»). */
async function viewerImageWith(uri: string) {
  await waitFor(() => {
    expect(uriOf(screen.getByTestId('client-photo-viewer-image'))).toBe(uri);
  });
  return screen.getByTestId('client-photo-viewer-image');
}

const rowIds = () =>
  screen.queryAllByTestId(/^client-photo-row-/).map((node) => String(node.props.testID).slice(17));

beforeEach(() => {
  jest.useFakeTimers();
  mockNativeSettings();
  captureBlocks.clear();
  onboarding.readState.mockReset();
  clients.list.mockReset().mockResolvedValue([ANA]);
  clients.get.mockReset().mockResolvedValue(ANA);
  plans.list.mockReset().mockResolvedValue([]);
  body.weightHistory.mockReset().mockResolvedValue([]);
  body.measurementHistory.mockReset().mockResolvedValue([]);
  sessions.history.mockReset().mockResolvedValue([]);
  photos.list.mockReset().mockResolvedValue(ALL);
  access.signedUrl.mockReset().mockImplementation((photoId) => Promise.resolve(urlFor(photoId)));
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

afterEach(() => {
  jest.restoreAllMocks();
  onlineManager.setOnline(true);
});

describe('la entrada desde «Progreso» (T7.5)', () => {
  it('la ficha tiene su tarjeta de fotos, sin leer ninguna foto hasta abrirla', async () => {
    await signInAsProfessional();
    await testRouter.navigate(`/professional/client/${CLIENT}`);
    await screen.findByTestId('client-panel-summary');

    await fireEvent.press(screen.getByTestId('client-tab-tracking'));

    const card = await screen.findByTestId('client-photos-card');
    expect(within(card).getByText('Fotos de progreso')).toBeOnTheScreen();
    expect(
      within(card).getByText(
        'Las fotos que tu cliente ha decidido compartir contigo. Cuando abres una, queda constancia de que la has visto.',
      ),
    ).toBeOnTheScreen();
    // Mirar el seguimiento no es mirar sus fotos: ni se lee la lista ni se pide ningún archivo.
    expect(photos.list).not.toHaveBeenCalled();
    expect(access.signedUrl).not.toHaveBeenCalled();

    const open = within(card).getByRole('button', { name: 'Ver las fotos' });
    expect(open.props.accessibilityHint).toBe('Abre la lista de fotos de progreso de tu cliente');
    await fireEvent.press(open);

    await waitFor(() => {
      expect(screen).toHavePathname(`/professional/client/${CLIENT}/photos`);
    });
  });
});

describe('la lista de fotos de un cliente (T7.5)', () => {
  it('enseña las fotos de ESE cliente, de la más reciente a la más antigua, con su día y su postura', async () => {
    await openPhotos();
    await screen.findByTestId('client-photo-row-p-3');

    expect(photos.list).toHaveBeenCalledWith(CLIENT);
    expect(rowIds()).toEqual(['p-3', 'p-4', 'p-2', 'p-1']);
    const first = within(screen.getByTestId('client-photo-row-p-3'));
    expect(first.getByText('1 de diciembre de 2026')).toBeOnTheScreen();
    expect(first.getByText('De frente')).toBeOnTheScreen();
    expect(
      within(screen.getByTestId('client-photo-row-p-4')).getByText('De lado'),
    ).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Foto de frente del 1 de diciembre de 2026' }),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('client-photo-row-p-3').props.accessibilityHint).toBe(
      'Abre la foto. Queda constancia de que la has visto.',
    );
  });

  it('ordena de la más reciente a la más antigua aunque el servidor las mande revueltas', async () => {
    photos.list.mockResolvedValue([OLDEST, NEWEST, MIDDLE, SIDE]);
    await openPhotos();
    await screen.findByTestId('client-photo-row-p-3');

    expect(rowIds()).toEqual(['p-3', 'p-4', 'p-2', 'p-1']);
  });

  it('cada fila se identifica por el id de su foto (varias fotos pueden ser del mismo día)', async () => {
    const sameDay = [
      photo('d-front', '2026-12-01', 'front'),
      photo('d-side', '2026-12-01', 'side'),
      photo('d-back', '2026-12-01', 'back'),
    ];
    photos.list.mockResolvedValue(sameDay);
    await openPhotos();
    await screen.findByTestId('client-photo-row-d-front');

    const list = screen.getByTestId('client-photos-list');
    const keyOf = list.props.keyExtractor as (item: ProgressPhoto, index: number) => string;
    expect(sameDay.map((item, index) => keyOf(item, index))).toEqual([
      'd-front',
      'd-side',
      'd-back',
    ]);
    expect(rowIds()).toHaveLength(3);
  });

  it('avisa de que cada foto que se abre queda registrada', async () => {
    await openPhotos();

    expect(await screen.findByTestId('client-photos-intro')).toHaveTextContent(
      'Solo ves las fotos que tu cliente ha decidido compartir contigo. Cuando abres una, queda constancia de que la has visto.',
    );
  });

  it('ver la lista NO es ver ninguna foto: no se pide ningún archivo', async () => {
    await openPhotos();
    await screen.findByTestId('client-photo-row-p-3');
    await jest.advanceTimersByTimeAsync(1000);

    expect(access.signedUrl).not.toHaveBeenCalled();
    expect(photos.signedUrl).not.toHaveBeenCalled();
    expect(screen.queryByRole('image')).toBeNull();
    // La lista no enseña fotos: no hay nada que proteger de una captura.
    expect(captureBlocks.size).toBe(0);
  });

  it('filtra por postura, con cuántas hay de cada una y diciendo cuál está elegida', async () => {
    await openPhotos();
    await screen.findByTestId('client-photo-row-p-3');

    expect(screen.getByRole('button', { name: 'Todas (4), seleccionado' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'De frente (3)' })).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('photo-filter-side'));
    expect(rowIds()).toEqual(['p-4']);

    await fireEvent.press(screen.getByTestId('photo-filter-back'));
    expect(rowIds()).toEqual([]);
    expect(screen.getByText('No hay fotos de esta postura.')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('photo-filter-all'));
    expect(rowIds()).toEqual(['p-3', 'p-4', 'p-2', 'p-1']);
  });

  it('sin fotos que ver dice por qué puede ser, y no enseña el filtro', async () => {
    photos.list.mockResolvedValue([]);
    await openPhotos();

    expect(await screen.findByTestId('client-photos-empty')).toBeOnTheScreen();
    expect(screen.getByText('No hay fotos que puedas ver')).toBeOnTheScreen();
    expect(
      screen.getByText(
        'Puede que aún no haya subido ninguna o que no haya dado su permiso para que las veas.',
      ),
    ).toBeOnTheScreen();
    expect(screen.queryByTestId('photo-filter')).toBeNull();
  });

  it('mientras lee la lista dice que carga, y no «no hay fotos»', async () => {
    photos.list.mockReturnValue(new Promise(() => undefined));
    await openPhotos();

    expect(await screen.findByText('Cargando las fotos…')).toBeOnTheScreen();
    expect(screen.queryByTestId('client-photos-empty')).toBeNull();
  });

  it('si la lista falla, enseña el texto de su error con «Reintentar», que la vuelve a leer', async () => {
    photos.list.mockRejectedValueOnce(new AppError('server'));
    await openPhotos();

    expect(await screen.findByText(errorsTexts.server)).toBeOnTheScreen();
    expect(screen.queryByTestId('client-photos-empty')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByTestId('client-photo-row-p-3')).toBeOnTheScreen();
    expect(photos.list).toHaveBeenCalledTimes(2);
  });

  it('una relectura que falla con la lista ya leída la deja y avisa', async () => {
    await openPhotos();
    await screen.findByTestId('client-photo-row-p-3');

    // Abrir una foto vuelve a leer la lista: que esa lectura falle.
    photos.list.mockRejectedValueOnce(new AppError('network'));
    await openViewer('p-3');

    expect(
      within(await screen.findByTestId('toast')).getByText(errorsTexts.network),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('client-photo-viewer')).toBeOnTheScreen();
  });

  it('avisa del tope cuando la lista llega llena (200), y no antes', async () => {
    photos.list.mockResolvedValue(
      Array.from({ length: 200 }, (_, index) => photo(`m-${String(index)}`, '2026-12-01')),
    );
    await openPhotos();

    expect(await screen.findByTestId('client-photos-limit')).toHaveTextContent(
      'Solo se enseñan las 200 fotos más recientes.',
    );
  });

  it('con 199 fotos no hay aviso de tope', async () => {
    photos.list.mockResolvedValue(
      Array.from({ length: 199 }, (_, index) => photo(`m-${String(index)}`, '2026-12-01')),
    );
    await openPhotos();

    await screen.findByTestId('photo-filter');
    expect(screen.queryByTestId('client-photos-limit')).toBeNull();
  });
});

describe('abrir una foto (T7.5)', () => {
  it('pide la URL de ESA foto a photo-access, una vez, y la enseña entera y sin caché de disco', async () => {
    await openPhotos();
    await openViewer('p-3');

    const image = await viewerImageWith(urlFor('p-3'));
    expect(access.signedUrl).toHaveBeenCalledTimes(1);
    expect(access.signedUrl).toHaveBeenCalledWith('p-3');
    expect(image.props.contentFit).toBe('contain');
    // La foto es un dato de salud de un tercero y la URL, una credencial: nada en el disco del móvil.
    expect(image.props.cachePolicy).toBe('memory');
    expect(StyleSheet.flatten(image.props.style).aspectRatio).toBe(1200 / 1600);
    expect(image.props.accessibilityLabel).toBe('Foto de frente del 1 de diciembre de 2026');
    expect(screen.getByText('Postura: De frente')).toBeOnTheScreen();
    expect(screen.getByText('Día: 1 de diciembre de 2026')).toBeOnTheScreen();
    // Las demás fotos de la lista no se piden.
    expect(photos.signedUrl).not.toHaveBeenCalled();
  });

  it('el profesional no puede capturar la foto abierta, y al salir se levanta el bloqueo (T9.12)', async () => {
    await openPhotos();
    await openViewer('p-3');
    await viewerImageWith(urlFor('p-3'));
    expect(captureBlocks.size).toBe(1);

    await testRouter.back();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });
    expect(captureBlocks.size).toBe(0);
  });

  it('cada vez que se abre una foto es un acceso nuevo', async () => {
    await openPhotos();
    await openViewer('p-3');
    await screen.findByTestId('client-photo-viewer-image');
    await testRouter.back();
    await waitFor(() => {
      expect(screen).toHavePathname(`/professional/client/${CLIENT}/photos`);
    });
    access.signedUrl.mockImplementation((photoId) => Promise.resolve(urlFor(photoId, 2)));

    await openViewer('p-3');

    await waitFor(() => {
      expect(uriOf(screen.getByTestId('client-photo-viewer-image'))).toBe(urlFor('p-3', 2));
    });
    expect(access.signedUrl).toHaveBeenCalledTimes(2);
  });

  it('mientras llega la URL dice que carga', async () => {
    access.signedUrl.mockReturnValue(new Promise(() => undefined));
    await openPhotos();
    await openViewer('p-3');

    const image = await screen.findByTestId('client-photo-viewer-image');
    expect(image.props.accessibilityLabel).toBe('Cargando la foto…');
  });

  it('si la función la niega dice por qué, sin el mensaje del servidor, y «Reintentar» hace otra petición', async () => {
    access.signedUrl.mockRejectedValueOnce(new AppError('forbidden'));
    await openPhotos();
    await openViewer('p-3');

    expect(await screen.findByText(errorsTexts.forbidden)).toBeOnTheScreen();
    // Un fallo no se repite solo: cada petición que llega es un acceso registrado.
    await jest.advanceTimersByTimeAsync(30_000);
    expect(access.signedUrl).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByTestId('photo-image-retry'));

    await waitFor(() => {
      expect(uriOf(screen.getByTestId('client-photo-viewer-image'))).toBe(urlFor('p-3'));
    });
    expect(access.signedUrl).toHaveBeenCalledTimes(2);
  });

  it('si la URL llega pero la imagen no se descarga, lo dice y «Reintentar» pide otra URL (otro acceso)', async () => {
    let signed = 0;
    access.signedUrl.mockImplementation((photoId) => {
      signed += 1;
      return Promise.resolve(urlFor(photoId, signed));
    });
    await openPhotos();
    await openViewer('p-3');
    const image = await viewerImageWith(urlFor('p-3', 1));

    await fireEvent(image, 'error', { nativeEvent: { error: 'Network request failed' } });

    expect(await screen.findByText('No se ha podido cargar la foto.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('photo-image-retry'));

    await viewerImageWith(urlFor('p-3', 2));
    expect(screen.queryByText('No se ha podido cargar la foto.')).toBeNull();
    expect(access.signedUrl).toHaveBeenCalledTimes(2);
  });

  it('se puede denunciar, y la denuncia sabe qué foto es (T9.1)', async () => {
    await openPhotos();
    await openViewer('p-3');

    await fireEvent.press(await screen.findByTestId('report-photo'));

    await waitFor(() => {
      expect(screen).toHavePathname(`/professional/client/${CLIENT}/report`);
    });
    expect(screen).toHaveSearchParams({ id: CLIENT, photoId: 'p-3' });
    expect(screen.getByTestId('report-photo-note')).toBeOnTheScreen();
  });

  it('una foto que ya no está en la lista (se retiró el permiso, se borró) lo dice sin pedir ningún archivo', async () => {
    await openPhotos();
    await screen.findByTestId('client-photo-row-p-3');
    await testRouter.navigate(`/professional/client/${CLIENT}/photos/otra`);

    expect(await screen.findByTestId('client-photo-viewer-not-found')).toBeOnTheScreen();
    expect(screen.getByText('Esa foto ya no está o ya no puedes verla.')).toBeOnTheScreen();
    expect(access.signedUrl).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Volver a las fotos' }));
    await waitFor(() => {
      expect(screen).not.toHavePathname(`/professional/client/${CLIENT}/photos/otra`);
    });
  });

  it('mientras lee la lista no dice que la foto ya no está ni pide nada', async () => {
    photos.list.mockReturnValue(new Promise(() => undefined));
    await signInAsProfessional();
    await testRouter.navigate(`/professional/client/${CLIENT}/photos/p-3`);
    await waitFor(() => {
      expect(screen).toHavePathname(`/professional/client/${CLIENT}/photos/p-3`);
    });

    expect(screen.queryByTestId('client-photo-viewer-not-found')).toBeNull();
    expect(screen.queryByTestId('client-photo-viewer')).toBeNull();
    expect(access.signedUrl).not.toHaveBeenCalled();
  });

  it('si la lista no se puede leer, dice por qué y deja reintentar', async () => {
    photos.list.mockRejectedValueOnce(new AppError('network'));
    await signInAsProfessional();
    await testRouter.navigate(`/professional/client/${CLIENT}/photos/p-3`);

    expect(await screen.findByText(errorsTexts.network)).toBeOnTheScreen();
    expect(access.signedUrl).not.toHaveBeenCalled();
  });
});

describe('si el cliente retira el permiso con las fotos abiertas (T9.3)', () => {
  const RECHECK = 10_000;
  const later = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
  /** Cada lectura falla con su propio error, como en la realidad. */
  const failWith = (code: 'forbidden' | 'network') =>
    photos.list.mockImplementation(() => Promise.reject(new AppError(code)));

  it('la foto abierta desaparece sola, dice por qué y no se pide ningún archivo más', async () => {
    await openPhotos();
    await openViewer('p-3');
    await viewerImageWith(urlFor('p-3'));
    photos.list.mockResolvedValue([]);

    await later(RECHECK);

    expect(await screen.findByTestId('client-photo-viewer-not-found')).toBeOnTheScreen();
    expect(screen.queryByTestId('client-photo-viewer-image')).toBeNull();
    expect(access.signedUrl).toHaveBeenCalledTimes(1);
  });

  it('la lista abierta se vacía sola', async () => {
    await openPhotos();
    await screen.findByTestId('client-photo-row-p-3');
    photos.list.mockResolvedValue([]);

    await later(RECHECK);

    expect(await screen.findByTestId('client-photos-empty')).toBeOnTheScreen();
    expect(rowIds()).toEqual([]);
  });

  it('mientras el permiso sigue, la foto se queda como está: volver a mirar la lista no es otro acceso', async () => {
    await openPhotos();
    await openViewer('p-3');
    await viewerImageWith(urlFor('p-3'));
    const reads = photos.list.mock.calls.length;

    await later(3 * RECHECK);

    expect(uriOf(screen.getByTestId('client-photo-viewer-image'))).toBe(urlFor('p-3'));
    expect(access.signedUrl).toHaveBeenCalledTimes(1);
    // Una lectura por turno: la lista que queda debajo del visor no pregunta también.
    expect(photos.list).toHaveBeenCalledTimes(reads + 3);
  });

  it('si la primera lectura falla, el error y su «Reintentar» se quedan quietos', async () => {
    failWith('forbidden');
    await openPhotos();
    await screen.findByText(errorsTexts.forbidden);
    const reads = photos.list.mock.calls.length;

    await later(3 * RECHECK);

    expect(screen.getByText(errorsTexts.forbidden)).toBeOnTheScreen();
    expect(photos.list).toHaveBeenCalledTimes(reads);
  });

  it('una racha de lecturas fallidas avisa una vez, y otra vez si se repite después de recuperarse', async () => {
    const toast = () => useToastStore.getState().toast;
    await openPhotos();
    await screen.findByTestId('client-photo-row-p-3');
    failWith('forbidden');

    await later(RECHECK);
    const first = toast();
    expect(first).toMatchObject({ messageKey: 'errors:forbidden' });
    await later(3 * RECHECK);
    expect([null, first]).toContain(toast());
    expect(screen.getByTestId('client-photo-row-p-3')).toBeOnTheScreen();

    await act(() => {
      useToastStore.setState({ toast: null });
    });
    photos.list.mockResolvedValue(ALL);
    await later(RECHECK);
    failWith('forbidden');
    await later(RECHECK);

    expect(toast()).toMatchObject({ messageKey: 'errors:forbidden' });
  });

  it('si la persona pulsa «Reintentar» y vuelve a fallar, se le dice', async () => {
    // Un fallo de red se repite solo unas cuantas veces antes de darse por perdido.
    const GIVE_UP = 20_000;
    await openPhotos();
    await screen.findByTestId('client-photo-row-p-3');
    failWith('network');
    await later(RECHECK + GIVE_UP);
    const first = useToastStore.getState().toast;
    expect(first?.onRetry).toBeDefined();

    await act(async () => {
      useToastStore.setState({ toast: null });
      first?.onRetry?.();
      await jest.advanceTimersByTimeAsync(GIVE_UP);
    });

    expect(useToastStore.getState().toast).toMatchObject({ messageKey: 'errors:network' });
  });
});
