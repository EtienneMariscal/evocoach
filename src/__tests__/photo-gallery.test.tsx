import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';
import { Alert, Dimensions, StyleSheet } from 'react-native';

import '@/core/i18n';
// Se carga aquí `react-native-svg` (lo usa la gráfica de peso, que es la sección de «Progreso» al abrirla): con la caché de Jest fría
// la primera prueba pasaría de los 5 s.
import '@/features/tracking';
import { AppError } from '@/core/errors';
import errorsTexts from '@/core/i18n/locales/es/errors.json';
import type * as OfflineModule from '@/core/offline';
import { hasPendingSyncWrites } from '@/core/offline';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { linksRepository } from '@/features/links/data/links-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { photoConsentRepository } from '@/features/photos/data/photo-consent-repository';
import { photosRepository } from '@/features/photos/data/photos-repository';
import type { ProgressPhoto } from '@/features/photos/domain/photo-gallery';
import type { PhotoPose } from '@/features/photos/domain/photo-rules';
import { todayRepository } from '@/features/today/data/today-repository';
import { bodyMeasurementsRepository } from '@/features/tracking/data/body-measurements-repository';
import { renderApp } from '@/testing/render-app';
import { captureBlocks } from '@/testing/screen-capture';
import { mockNativeSettings } from '@/ui/test-utils';

jest.mock('@/features/onboarding/data/onboarding-repository', () => ({
  onboardingRepository: {
    readState: jest.fn(),
    previewInvitation: jest.fn(),
    completeOnboarding: jest.fn(),
    recordConsent: jest.fn(),
  },
}));
jest.mock('@/features/links/data/links-repository', () => ({
  linksRepository: { myProfessional: jest.fn(), redeem: jest.fn(), endLink: jest.fn() },
}));
jest.mock('@/features/today/data/today-repository', () => ({
  todayRepository: { activeDiet: jest.fn() },
}));
jest.mock('@/core/offline', () => ({
  ...jest.requireActual<typeof OfflineModule>('@/core/offline'),
  hasPendingSyncWrites: jest.fn(),
}));
jest.mock('@/features/tracking/data/body-measurements-repository', () => ({
  WEIGHT_HISTORY_LIMIT: 400,
  bodyMeasurementsRepository: { weightHistory: jest.fn(), saveWeight: jest.fn() },
}));
jest.mock('@/features/photos/data/photos-repository', () => ({
  photosRepository: { save: jest.fn(), list: jest.fn(), signedUrl: jest.fn(), remove: jest.fn() },
}));
jest.mock('@/features/photos/data/photo-consent-repository', () => ({
  photoConsentRepository: { isGranted: jest.fn(), grant: jest.fn() },
}));
// El adaptador de la cámara y la galería: en Jest no hay módulos nativos.
jest.mock('@/core/media', () => ({
  deletePhotoFile: jest.fn(),
  ensureCameraAccess: jest.fn(),
  openAppSettings: jest.fn(),
  openPhotoEncoder: jest.fn(),
  pickPhoto: jest.fn(),
}));

const onboarding = jest.mocked(onboardingRepository);
const links = jest.mocked(linksRepository);
const today = jest.mocked(todayRepository);
const measurements = jest.mocked(bodyMeasurementsRepository);
const pendingWrites = jest.mocked(hasPendingSyncWrites);
const photos = jest.mocked(photosRepository);
const consent = jest.mocked(photoConsentRepository);

const CLIENT = 'cli-1';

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

const signedUrlFor = (path: string) => `https://storage.test/sign/${path}?token=firma`;

/** La URL que lleva una imagen de `expo-image` (su `source` llega al componente nativo como una lista). */
function uriOf(image: { props: { source?: unknown } }): string | undefined {
  const source = image.props.source;
  const first = (Array.isArray(source) ? source[0] : source) as { uri?: string } | undefined;
  return first?.uri;
}

/** Los botones que `Alert.alert` recibió en su última llamada. */
function alertButtons(alert: jest.SpyInstance) {
  const buttons = alert.mock.calls.at(-1)?.[2];
  if (!Array.isArray(buttons)) {
    throw new Error('No se abrió ninguna confirmación.');
  }
  return buttons as { text: string; style?: string; onPress?: () => void }[];
}

/** Abre «Progreso» → «Fotos» como la vería quien tiene el alta completa y espera a que la lista se pinte. */
async function openGallery() {
  useSessionStore.getState().applySession(fakeAuthSession(CLIENT));
  onboarding.readState.mockResolvedValue({ completed: true, role: 'client' });
  await renderApp('/client');
  await waitFor(() => {
    expect(screen).toHavePathname('/client');
  });
  await testRouter.navigate('/client/progress');
  await waitFor(() => {
    expect(screen).toHavePathname('/client/progress');
  });
  await fireEvent.press(await screen.findByTestId('progress-section-photos'));
  await screen.findByTestId('photos-panel');
}

async function openPhoto(id: string) {
  await fireEvent.press(await screen.findByTestId(`photo-thumb-${id}`));
  await waitFor(() => {
    expect(screen).toHavePathname(`/client/photos/${id}`);
  });
}

const thumbIds = () =>
  screen.queryAllByTestId(/^photo-thumb-/).map((node) => String(node.props.testID).slice(12));

afterEach(() => {
  jest.restoreAllMocks();
  onlineManager.setOnline(true);
});

beforeEach(() => {
  jest.useFakeTimers();
  mockNativeSettings();
  captureBlocks.clear();
  pendingWrites.mockReset().mockResolvedValue(false);
  onboarding.readState.mockReset();
  links.myProfessional.mockReset().mockResolvedValue(null);
  today.activeDiet.mockReset().mockResolvedValue(null);
  measurements.weightHistory.mockReset().mockResolvedValue([]);
  photos.save.mockReset().mockResolvedValue(undefined);
  photos.list.mockReset().mockResolvedValue(ALL);
  photos.signedUrl.mockReset().mockImplementation((path) => Promise.resolve(signedUrlFor(path)));
  photos.remove.mockReset().mockResolvedValue(undefined);
  consent.isGranted.mockReset().mockResolvedValue(true);
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

describe('la galería de «Progreso» → «Fotos» (T7.4)', () => {
  it('enseña las fotos de la más reciente a la más antigua, con su día y su postura', async () => {
    await openGallery();
    await screen.findByTestId('photo-thumb-p-3');

    expect(photos.list).toHaveBeenCalledWith(CLIENT);
    expect(thumbIds()).toEqual(['p-3', 'p-4', 'p-2', 'p-1']);
    const first = within(screen.getByTestId('photo-thumb-p-3'));
    expect(first.getByText('1 de diciembre de 2026')).toBeOnTheScreen();
    expect(first.getByText('De frente')).toBeOnTheScreen();
    expect(within(screen.getByTestId('photo-thumb-p-4')).getByText('De lado')).toBeOnTheScreen();
    expect(
      screen.getByRole('button', { name: 'Foto de frente del 1 de diciembre de 2026' }),
    ).toBeOnTheScreen();
  });

  it('pide la URL de cada foto con su ruta y la pinta sin caché de disco', async () => {
    await openGallery();

    const image = await screen.findByTestId('photo-image-p-3');
    expect(photos.signedUrl).toHaveBeenCalledWith(`${CLIENT}/p-3.jpg`);
    expect(uriOf(image)).toBe(signedUrlFor(`${CLIENT}/p-3.jpg`));
    // La foto es un dato de salud y la URL, una credencial: nada en el disco del móvil.
    expect(image.props.cachePolicy).toBe('memory');
    // La miniatura recorta (todas iguales, 3:4) y es una imagen con nombre para el lector de pantalla.
    expect(image.props.contentFit).toBe('cover');
    expect(StyleSheet.flatten(image.props.style).aspectRatio).toBe(3 / 4);
    expect(image.props.accessibilityRole).toBe('image');
    expect(image.props.accessibilityLabel).toBe('Foto de frente del 1 de diciembre de 2026');
  });

  it('mientras se ven las fotos no se puede capturar la pantalla; al pasar a otra pestaña, sí (T9.12)', async () => {
    await openGallery();
    await screen.findByTestId('photo-thumb-p-3');
    await jest.advanceTimersByTimeAsync(1000);
    expect(captureBlocks.size).toBeGreaterThan(0);

    // «Progreso» sigue montada detrás: lo que cuenta es la pantalla que está delante.
    await testRouter.navigate('/client');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });
    expect(captureBlocks.size).toBe(0);

    await testRouter.navigate('/client/progress');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });
    expect(captureBlocks.size).toBeGreaterThan(0);
  });

  it('en las otras secciones de «Progreso» se puede capturar', async () => {
    await openGallery();
    await screen.findByTestId('photo-thumb-p-3');

    await fireEvent.press(screen.getByTestId('progress-section-weight'));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });

    expect(captureBlocks.size).toBe(0);
  });

  it('cada foto se anuncia como un botón que la abre', async () => {
    await openGallery();

    const thumb = await screen.findByTestId('photo-thumb-p-3');
    expect(thumb.props.accessibilityHint).toBe('Abre la foto');
  });

  it('«Añadir una foto» abre la captura de una foto nueva', async () => {
    await openGallery();
    await screen.findByTestId('photo-thumb-p-3');

    await fireEvent.press(screen.getByTestId('photos-add'));

    await waitFor(() => {
      expect(screen).toHavePathname('/client/photos/new');
    });
  });

  it('mientras llega la URL de una foto, su hueco dice que carga', async () => {
    photos.signedUrl.mockReturnValue(new Promise(() => undefined));
    await openGallery();

    const image = await screen.findByTestId('photo-image-p-3');
    expect(image.props.accessibilityLabel).toBe('Cargando la foto…');
    expect(image.props.accessible).toBe(true);
  });

  it('sin fotos lo dice, una vez leída la lista', async () => {
    photos.list.mockResolvedValue([]);
    await openGallery();

    expect(await screen.findByTestId('photos-empty')).toBeOnTheScreen();
    expect(screen.getByText('Aún no tienes fotos')).toBeOnTheScreen();
    expect(screen.queryByTestId('photo-filter')).toBeNull();
    // Añadir una foto sigue a mano.
    expect(screen.getByRole('button', { name: 'Añadir una foto' })).toBeOnTheScreen();
  });

  it('mientras lee la lista dice que carga, y no «no tienes fotos»', async () => {
    photos.list.mockReturnValue(new Promise(() => undefined));
    await openGallery();

    expect(await screen.findByText('Cargando tus fotos…')).toBeOnTheScreen();
    expect(screen.queryByTestId('photos-empty')).toBeNull();
  });

  it('si la lista falla, enseña el texto de su error con «Reintentar», que la vuelve a leer', async () => {
    photos.list.mockRejectedValueOnce(new AppError('server'));
    await openGallery();

    expect(await screen.findByText(errorsTexts.server)).toBeOnTheScreen();
    expect(screen.queryByTestId('photos-empty')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByTestId('photo-thumb-p-3')).toBeOnTheScreen();
    expect(photos.list).toHaveBeenCalledTimes(2);
  });

  it('filtra por postura, con cuántas hay de cada una y diciendo cuál está elegida', async () => {
    await openGallery();
    await screen.findByTestId('photo-thumb-p-3');

    expect(screen.getByRole('button', { name: 'Todas (4), seleccionado' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'De frente (3)' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'De lado (1)' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'De espaldas (0)' })).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('photo-filter-side'));
    expect(thumbIds()).toEqual(['p-4']);
    expect(screen.getByRole('button', { name: 'De lado (1), seleccionado' })).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('photo-filter-front'));
    expect(thumbIds()).toEqual(['p-3', 'p-2', 'p-1']);

    await fireEvent.press(screen.getByTestId('photo-filter-back'));
    expect(thumbIds()).toEqual([]);
    expect(screen.getByText('No tienes fotos de esta postura.')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('photo-filter-all'));
    expect(thumbIds()).toEqual(['p-3', 'p-4', 'p-2', 'p-1']);
  });

  it('la postura elegida va rellena y las demás solo con contorno', async () => {
    await openGallery();
    await screen.findByTestId('photo-thumb-p-3');
    const fill = (testID: string) =>
      StyleSheet.flatten(screen.getByTestId(testID).props.style).backgroundColor;

    expect(fill('photo-filter-all')).not.toBe('transparent');
    expect(fill('photo-filter-front')).toBe('transparent');

    await fireEvent.press(screen.getByTestId('photo-filter-side'));

    expect(fill('photo-filter-side')).not.toBe('transparent');
    expect(fill('photo-filter-all')).toBe('transparent');
  });

  it('una foto cuya URL no llega lo dice en esa foto, sin botón dentro de la tarjeta, y el resto se ve', async () => {
    photos.signedUrl.mockImplementation((path) =>
      path.endsWith('/p-2.jpg')
        ? Promise.reject(new AppError('server'))
        : Promise.resolve(signedUrlFor(path)),
    );
    await openGallery();

    const broken = await screen.findByTestId('photo-image-p-2');
    expect(within(broken).getByText(errorsTexts.server)).toBeOnTheScreen();
    // Un botón no va dentro de la tarjeta, que ya es un botón: se reintenta desde la foto abierta.
    expect(within(screen.getByTestId('photo-thumb-p-2')).queryByText('Reintentar')).toBeNull();
    // Y se oye, no solo se ve: la tarjeta entera es un botón con su propio nombre.
    expect(screen.getByTestId('photo-thumb-p-2')).toHaveAccessibleName(
      new RegExp(`^Foto de .*\\. ${errorsTexts.server}$`),
    );
    expect(uriOf(await screen.findByTestId('photo-image-p-3'))).toBe(
      signedUrlFor(`${CLIENT}/p-3.jpg`),
    );
  });

  it.each([
    [1, 3 / 4],
    // Al 200 % el aviso no cabe en ese hueco y saldría recortado.
    [2, undefined],
  ])('con la letra a %s×, el hueco de una foto que falla mide %s', async (fontScale, ratio) => {
    const window = Dimensions.get('window');
    Dimensions.set({ window: { ...window, fontScale } });
    try {
      photos.signedUrl.mockRejectedValue(new AppError('server'));
      await openGallery();
      await within(await screen.findByTestId('photo-thumb-p-2')).findByText(errorsTexts.server);
      const frame = StyleSheet.flatten(screen.getByTestId('photo-image-p-2').props.style);
      expect(frame.aspectRatio).toBe(ratio);
    } finally {
      Dimensions.set({ window });
    }
  });

  it('una miniatura cuya imagen no se descarga lo dice, sin botón dentro de la tarjeta', async () => {
    await openGallery();
    const image = await screen.findByTestId('photo-image-p-2');

    await fireEvent(image, 'error', { nativeEvent: { error: 'Network request failed' } });

    const thumb = within(screen.getByTestId('photo-thumb-p-2'));
    expect(await thumb.findByText('No se ha podido cargar la foto.')).toBeOnTheScreen();
    expect(thumb.queryByText('Reintentar')).toBeNull();
    expect(screen.getByTestId('photo-thumb-p-2')).toHaveAccessibleName(
      /^Foto de .*\. No se ha podido cargar la foto\.$/,
    );
    expect(screen.getByTestId('photo-thumb-p-3')).not.toHaveAccessibleName(/No se ha podido/);
    // Las demás siguen pintadas.
    expect(uriOf(screen.getByTestId('photo-image-p-3'))).toBe(signedUrlFor(`${CLIENT}/p-3.jpg`));
  });

  it('avisa del tope cuando la lista llega llena (200), y no antes', async () => {
    const many = Array.from({ length: 200 }, (_, index) =>
      photo(`m-${String(index)}`, '2026-12-01'),
    );
    photos.list.mockResolvedValue(many);
    await openGallery();

    expect(await screen.findByTestId('photos-limit')).toHaveTextContent(
      'Solo se enseñan tus 200 fotos más recientes.',
    );
  });

  it('con 199 fotos no hay aviso de tope', async () => {
    photos.list.mockResolvedValue(
      Array.from({ length: 199 }, (_, index) => photo(`m-${String(index)}`, '2026-12-01')),
    );
    await openGallery();

    await screen.findByTestId('photo-filter');
    expect(screen.queryByTestId('photos-limit')).toBeNull();
  });

  it('una relectura que falla con la lista ya leída la deja y avisa', async () => {
    await openGallery();
    await screen.findByTestId('photo-thumb-p-3');

    photos.list.mockRejectedValueOnce(new AppError('network'));
    // Guardar una foto invalida la lista; aquí basta con que se vuelva a leer.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });
    await fireEvent.press(screen.getByTestId('progress-section-weight'));
    await fireEvent.press(screen.getByTestId('progress-section-photos'));

    expect(
      within(await screen.findByTestId('toast')).getByText(errorsTexts.network),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('photo-thumb-p-3')).toBeOnTheScreen();
  });
});

describe('una foto abierta (T7.4)', () => {
  it('la enseña entera, con su postura, su día y su tamaño', async () => {
    await openGallery();
    await openPhoto('p-3');

    const image = await screen.findByTestId('photo-detail-image');
    expect(uriOf(image)).toBe(signedUrlFor(`${CLIENT}/p-3.jpg`));
    expect(image.props.contentFit).toBe('contain');
    expect(image.props.cachePolicy).toBe('memory');
    // En grande conserva la proporción de la propia foto (1200 × 1600).
    expect(StyleSheet.flatten(image.props.style).aspectRatio).toBe(1200 / 1600);
    expect(screen.getByText('Postura: De frente')).toBeOnTheScreen();
    expect(screen.getByText('Día: 1 de diciembre de 2026')).toBeOnTheScreen();
    expect(screen.getByText('1200 × 1600 píxeles · 412 KB')).toBeOnTheScreen();
    // Con otra foto de su postura se puede comparar: no se dice lo contrario. Y borrar se ve como lo destructivo que es (relleno).
    expect(screen.getByRole('button', { name: 'Comparar con otra' })).toBeEnabled();
    expect(screen.queryByTestId('photo-compare-none')).toBeNull();
    expect(
      StyleSheet.flatten(screen.getByTestId('photo-delete').props.style).backgroundColor,
    ).not.toBe('transparent');
  });

  it('tampoco se puede capturar la foto abierta (T9.12)', async () => {
    await openGallery();
    await openPhoto('p-3');
    await screen.findByTestId('photo-detail-image');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1000);
    });

    // Las miniaturas de detrás ya lo han soltado: solo queda la foto abierta.
    expect(captureBlocks.size).toBe(1);
  });

  it('mientras lee la lista no dice que la foto ya no está', async () => {
    photos.list.mockReturnValue(new Promise(() => undefined));
    await openGallery();

    await testRouter.navigate('/client/photos/p-3');
    await waitFor(() => {
      expect(screen).toHavePathname('/client/photos/p-3');
    });

    expect(screen.queryByTestId('photo-not-found')).toBeNull();
    expect(screen.queryByTestId('photo-detail')).toBeNull();
  });

  it('«Comparar con otra» abre el comparador con esa foto', async () => {
    await openGallery();
    await openPhoto('p-3');

    await fireEvent.press(screen.getByRole('button', { name: 'Comparar con otra' }));

    await waitFor(() => {
      expect(screen).toHavePathname('/client/photos/compare');
    });
    expect(screen).toHaveSearchParams({ photoId: 'p-3' });
  });

  it('sin otra foto de la misma postura, no se puede comparar y lo explica', async () => {
    await openGallery();
    await openPhoto('p-4');

    expect(screen.getByRole('button', { name: 'Comparar con otra' })).toBeDisabled();
    expect(screen.getByTestId('photo-compare-none')).toHaveTextContent(
      'Para comparar necesitas otra foto de la misma postura.',
    );
  });

  it('si la URL no llega, dice por qué y deja reintentarla desde aquí', async () => {
    let failing = true;
    photos.signedUrl.mockImplementation((path) =>
      failing && path.endsWith('/p-1.jpg')
        ? Promise.reject(new AppError('network'))
        : Promise.resolve(signedUrlFor(path)),
    );
    await openGallery();
    await openPhoto('p-1');

    expect(await screen.findByText(errorsTexts.network)).toBeOnTheScreen();
    failing = false;
    await fireEvent.press(screen.getByTestId('photo-image-retry'));

    await waitFor(() => {
      expect(uriOf(screen.getByTestId('photo-detail-image'))).toBe(
        signedUrlFor(`${CLIENT}/p-1.jpg`),
      );
    });
  });

  it('si la URL llega pero la imagen no se descarga, lo dice y «Reintentar» pide otra URL', async () => {
    let signed = 0;
    photos.signedUrl.mockImplementation((path) => {
      signed += 1;
      return Promise.resolve(`${signedUrlFor(path)}&n=${String(signed)}`);
    });
    await openGallery();
    await openPhoto('p-3');
    const image = await screen.findByTestId('photo-detail-image');
    const failedUri = uriOf(image);

    await fireEvent(image, 'error', { nativeEvent: { error: 'Network request failed' } });

    expect(await screen.findByText('No se ha podido cargar la foto.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('photo-image-retry'));

    await waitFor(() => {
      const retried = screen.getByTestId('photo-detail-image');
      expect(uriOf(retried)).toMatch(/&n=\d+$/);
      expect(uriOf(retried)).not.toBe(failedUri);
    });
    expect(screen.queryByText('No se ha podido cargar la foto.')).toBeNull();
    expect(
      photos.signedUrl.mock.calls.filter(([path]) => path === `${CLIENT}/p-3.jpg`),
    ).toHaveLength(2);
  });

  it('una foto que ya no está lo dice y deja volver', async () => {
    await openGallery();
    await screen.findByTestId('photo-thumb-p-3');
    await testRouter.navigate('/client/photos/otra');

    expect(await screen.findByTestId('photo-not-found')).toBeOnTheScreen();
    expect(screen.getByText('Esa foto ya no está. Puede que la hayas borrado.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Volver a mis fotos' }));
    await waitFor(() => {
      expect(screen).not.toHavePathname('/client/photos/otra');
    });
  });
});

describe('borrar una foto (T7.4)', () => {
  async function openConfirmation(id = 'p-3') {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await openGallery();
    await openPhoto(id);
    await fireEvent.press(await screen.findByRole('button', { name: 'Borrar la foto' }));
    return alert;
  }

  async function confirm(alert: jest.SpyInstance) {
    await act(async () => {
      alertButtons(alert)
        .find((button) => button.style === 'destructive')
        ?.onPress?.();
    });
  }

  it('pide confirmación diciendo qué pasa y no borra nada hasta confirmar', async () => {
    const alert = await openConfirmation();

    expect(alert).toHaveBeenCalledTimes(1);
    expect(alert.mock.calls[0]?.[0]).toBe('¿Borrar esta foto?');
    expect(alert.mock.calls[0]?.[1]).toBe(
      'Se borra de tu cuenta para siempre y tu profesional dejará de verla. No se puede deshacer.',
    );
    const buttons = alertButtons(alert);
    expect(buttons.find((button) => button.style === 'cancel')?.text).toBe('Cancelar');
    expect(buttons.find((button) => button.style === 'destructive')?.text).toBe('Borrar');
    expect(photos.remove).not.toHaveBeenCalled();
    expect(screen.getByTestId('photo-detail')).toBeOnTheScreen();
  });

  it('al confirmar borra ESA foto y vuelve a la galería, que ya no la tiene', async () => {
    const alert = await openConfirmation('p-3');
    photos.list.mockResolvedValue([SIDE, MIDDLE, OLDEST]);

    await confirm(alert);

    await waitFor(() => {
      expect(photos.remove).toHaveBeenCalledWith({ clientId: CLIENT, photoId: 'p-3' });
    });
    await waitFor(() => {
      expect(screen).toHavePathname('/client/progress');
    });
    await waitFor(() => {
      expect(thumbIds()).toEqual(['p-4', 'p-2', 'p-1']);
    });
    expect(photos.remove).toHaveBeenCalledTimes(1);
  });

  it('mientras borra dice «Borrando la foto…» y no hay un segundo borrado', async () => {
    const alert = await openConfirmation();
    let finish: () => void = () => undefined;
    photos.remove.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    photos.list.mockResolvedValue([SIDE, MIDDLE, OLDEST]);

    await confirm(alert);
    // El estado de la mutación se avisa en un `setTimeout(0)` (hay timers falsos).
    await act(async () => {
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByText('Borrando la foto…')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Borrar la foto' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Comparar con otra' })).toBeDisabled();
    await act(async () => {
      finish();
    });
    await waitFor(() => {
      expect(screen).toHavePathname('/client/progress');
    });
  });

  it('si falla avisa con el texto del error y «Reintentar» repite sin volver a preguntar', async () => {
    const alert = await openConfirmation();
    photos.remove.mockRejectedValueOnce(new AppError('network'));

    await confirm(alert);

    const toast = await screen.findByTestId('toast');
    expect(within(toast).getByText(errorsTexts.network)).toBeOnTheScreen();
    // La foto sigue ahí, en su pantalla.
    expect(screen.getByTestId('photo-detail')).toBeOnTheScreen();
    expect(screen).toHavePathname('/client/photos/p-3');

    photos.list.mockResolvedValue([SIDE, MIDDLE, OLDEST]);
    await fireEvent.press(within(toast).getByRole('button', { name: 'Reintentar' }));

    await waitFor(() => {
      expect(photos.remove).toHaveBeenCalledTimes(2);
    });
    expect(alert).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(screen).toHavePathname('/client/progress');
    });
  });

  it('cancelar no borra', async () => {
    const alert = await openConfirmation();

    const cancel = alertButtons(alert).find((button) => button.style === 'cancel');
    expect(cancel?.onPress).toBeUndefined();
    expect(photos.remove).not.toHaveBeenCalled();
  });
});

describe('el comparador (T7.4)', () => {
  async function openCompare(id: string) {
    await openGallery();
    await openPhoto(id);
    await fireEvent.press(await screen.findByRole('button', { name: 'Comparar con otra' }));
    await screen.findByTestId('photo-compare');
  }

  const before = () => within(screen.getByTestId('photo-before'));
  const after = () => within(screen.getByTestId('photo-after'));

  it('propone la más antigua de la misma postura y pone la anterior a la izquierda', async () => {
    await openCompare('p-3');

    expect(before().getByText('Antes · 1 de octubre de 2026')).toBeOnTheScreen();
    expect(after().getByText('Después · 1 de diciembre de 2026')).toBeOnTheScreen();
    expect(uriOf(await screen.findByTestId('photo-before-image'))).toBe(
      signedUrlFor(`${CLIENT}/p-1.jpg`),
    );
    expect(uriOf(await screen.findByTestId('photo-after-image'))).toBe(
      signedUrlFor(`${CLIENT}/p-3.jpg`),
    );
    expect(screen.getByTestId('photo-compare-elapsed')).toHaveTextContent(
      'Han pasado 61 días entre las dos fotos.',
    );
    // Las dos fotos se reparten el ancho a partes iguales, y la pareja propuesta es la que va marcada.
    expect(StyleSheet.flatten(screen.getByTestId('photo-before').props.style).flex).toBe(1);
    expect(StyleSheet.flatten(screen.getByTestId('photo-after').props.style).flex).toBe(1);
    expect(screen.getByTestId('photo-compare-pick-p-1')).toBeChecked();
    expect(screen.getByTestId('photo-compare-pick-p-2')).not.toBeChecked();
  });

  it('si una URL no llega lo dice en esa foto y deja reintentarla desde el comparador', async () => {
    let failing = true;
    photos.signedUrl.mockImplementation((path) =>
      failing && path.endsWith('/p-1.jpg')
        ? Promise.reject(new AppError('network'))
        : Promise.resolve(signedUrlFor(path)),
    );
    await openCompare('p-3');

    expect(await before().findByText(errorsTexts.network)).toBeOnTheScreen();
    failing = false;
    // En media pantalla no cabe con la letra grande: se queda en una línea en vez de partirse.
    expect(before().getByText('Reintentar').props.numberOfLines).toBe(1);
    // Puede haber dos a la vez: cada uno dice de qué foto es.
    await fireEvent.press(
      before().getByRole('button', { name: 'Reintentar: Foto de frente del 1 de octubre de 2026' }),
    );

    await waitFor(() => {
      expect(uriOf(screen.getByTestId('photo-before-image'))).toBe(
        signedUrlFor(`${CLIENT}/p-1.jpg`),
      );
    });
  });

  it('con un día que no existe no inventa los días que han pasado', async () => {
    photos.list.mockResolvedValue([photo('q-2', '2026-02-30'), photo('q-1', '2026-12-01')]);
    await openGallery();
    await screen.findByTestId('photo-thumb-q-1');
    await testRouter.navigate('/client/photos/compare?photoId=q-2');
    await screen.findByTestId('photo-compare');

    expect(screen.queryByTestId('photo-compare-elapsed')).toBeNull();
  });

  it('la más antigua se compara con la más reciente, y la «antes» sigue a la izquierda', async () => {
    await openCompare('p-1');

    expect(before().getByText('Antes · 1 de octubre de 2026')).toBeOnTheScreen();
    expect(after().getByText('Después · 1 de diciembre de 2026')).toBeOnTheScreen();
  });

  it('solo ofrece fotos de la misma postura, y elegir otra cambia la pareja', async () => {
    await openCompare('p-3');

    expect(screen.queryByTestId('photo-compare-pick-p-4')).toBeNull();
    expect(screen.queryByTestId('photo-compare-pick-p-3')).toBeNull();
    expect(screen.getByTestId('photo-compare-pick-p-1')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('photo-compare-pick-p-2'));

    expect(before().getByText('Antes · 1 de noviembre de 2026')).toBeOnTheScreen();
    expect(after().getByText('Después · 1 de diciembre de 2026')).toBeOnTheScreen();
    expect(screen.getByTestId('photo-compare-elapsed')).toHaveTextContent(
      'Han pasado 30 días entre las dos fotos.',
    );
  });

  it('con un día de diferencia usa el singular, y con el mismo día lo dice', async () => {
    photos.list.mockResolvedValue([
      photo('q-3', '2026-12-02'),
      photo('q-2', '2026-12-02'),
      photo('q-1', '2026-12-01'),
    ]);
    await openGallery();
    await screen.findByTestId('photo-thumb-q-3');
    await testRouter.navigate('/client/photos/compare?photoId=q-3');
    await screen.findByTestId('photo-compare');

    // La más antigua es q-1 (1 día antes).
    expect(screen.getByTestId('photo-compare-elapsed')).toHaveTextContent(
      'Ha pasado 1 día entre las dos fotos.',
    );

    await fireEvent.press(screen.getByTestId('photo-compare-pick-q-2'));
    expect(screen.getByTestId('photo-compare-elapsed')).toHaveTextContent(
      'Las dos fotos son del mismo día.',
    );
  });

  it('sin otra foto de esa postura no hay con qué comparar', async () => {
    await openGallery();
    await screen.findByTestId('photo-thumb-p-3');
    await testRouter.navigate('/client/photos/compare?photoId=p-4');

    expect(await screen.findByTestId('photo-compare-none')).toBeOnTheScreen();
    expect(
      screen.getByText('Necesitas al menos dos fotos de la misma postura para compararlas.'),
    ).toBeOnTheScreen();
    expect(screen.queryByTestId('photo-compare')).toBeNull();
  });

  it('una foto que ya no está lo dice y deja volver', async () => {
    await openGallery();
    await screen.findByTestId('photo-thumb-p-3');
    await testRouter.navigate('/client/photos/compare?photoId=otra');

    expect(await screen.findByTestId('photo-compare-not-found')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Volver a mis fotos' }));
    await waitFor(() => {
      expect(screen).not.toHavePathname('/client/photos/compare');
    });
  });

  it('si la foto elegida se borra mientras tanto, vuelve a la que se propone', async () => {
    await openCompare('p-3');
    await fireEvent.press(screen.getByTestId('photo-compare-pick-p-2'));
    expect(before().getByText('Antes · 1 de noviembre de 2026')).toBeOnTheScreen();

    // La lista llega sin p-2 (la borró otro dispositivo): se vuelve a leer al volver a la sección.
    photos.list.mockResolvedValue([NEWEST, SIDE, OLDEST]);
    await testRouter.navigate('/client/progress');
    await fireEvent.press(await screen.findByTestId('progress-section-weight'));
    await fireEvent.press(screen.getByTestId('progress-section-photos'));
    await waitFor(() => {
      expect(screen.queryByTestId('photo-thumb-p-2')).toBeNull();
    });
    await testRouter.navigate('/client/photos/compare?photoId=p-3');

    expect(await screen.findByText('Antes · 1 de octubre de 2026')).toBeOnTheScreen();
  });
});
