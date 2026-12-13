import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { testRouter } from 'expo-router/testing-library';

import '@/core/i18n';
// Se carga aquí `react-native-svg` (lo usa la gráfica de peso, que es la sección de «Progreso» al abrirla): con la caché de Jest fría
// la primera prueba pasaría de los 5 s. Al recoger el fichero no hay límite por prueba.
import '@/features/tracking';
import { AppError } from '@/core/errors';
import errorsTexts from '@/core/i18n/locales/es/errors.json';
import photosTexts from '@/core/i18n/locales/es/photos.json';
import {
  deletePhotoFile,
  ensureCameraAccess,
  openAppSettings,
  openPhotoEncoder,
  pickPhoto,
  type PhotoEncoder,
} from '@/core/media';
import type * as OfflineModule from '@/core/offline';
import { hasPendingSyncWrites } from '@/core/offline';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { linksRepository } from '@/features/links/data/links-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { todayRepository } from '@/features/today/data/today-repository';
import { bodyMeasurementsRepository } from '@/features/tracking/data/body-measurements-repository';
import { renderApp } from '@/testing/render-app';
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
// El adaptador de la cámara y la galería: en Jest no hay módulos nativos. La capa de datos y la pantalla son las reales.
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
const access = jest.mocked(ensureCameraAccess);
const pick = jest.mocked(pickPhoto);
const openEncoder = jest.mocked(openPhotoEncoder);
const remove = jest.mocked(deletePhotoFile);
const settings = jest.mocked(openAppSettings);
const texts = photosTexts;

const PICKED = { uri: 'file:///cache/ImagePicker/original.jpg', width: 4000, height: 3000 };
const READY_URI = 'file:///cache/ImageManipulator/ready.jpg';

/** El codificador que devuelve una foto de 1600 × 1200 que pesa 412 000 bytes, sea cual sea la calidad. */
function readyEncoder(uri = READY_URI): PhotoEncoder {
  return {
    save: jest.fn(() => Promise.resolve({ uri, width: 1600, height: 1200, bytes: 412_000 })),
    close: jest.fn(),
  };
}

/** Abre «Progreso» y la sección «Fotos» como la vería quien tiene el alta completa. */
async function openPhotosSection() {
  useSessionStore.getState().applySession(fakeAuthSession('cli-1'));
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

async function openCapture() {
  await openPhotosSection();
  await fireEvent.press(screen.getByTestId('photos-add'));
  await waitFor(() => {
    expect(screen).toHavePathname('/client/photos/new');
  });
  await screen.findByTestId('photo-camera');
}

afterEach(() => {
  jest.restoreAllMocks();
  onlineManager.setOnline(true);
});

beforeEach(() => {
  jest.useFakeTimers();
  mockNativeSettings();
  pendingWrites.mockReset().mockResolvedValue(false);
  onboarding.readState.mockReset();
  links.myProfessional.mockReset().mockResolvedValue(null);
  today.activeDiet.mockReset().mockResolvedValue(null);
  measurements.weightHistory.mockReset().mockResolvedValue([]);
  access.mockReset().mockResolvedValue('granted');
  pick.mockReset().mockResolvedValue(PICKED);
  openEncoder.mockReset().mockImplementation(() => Promise.resolve(readyEncoder()));
  remove.mockReset();
  settings.mockReset().mockResolvedValue(undefined);
  useSessionStore.setState(LOADING_SESSION);
  useRecoveryStore.setState({ pending: false });
  useToastStore.setState({ toast: null });
});

describe('«Progreso» · la sección «Fotos» (T7.1)', () => {
  it('es la cuarta sección del selector y enseña el acceso a añadir una foto', async () => {
    await openPhotosSection();

    expect(screen.getByTestId('progress-section-photos')).toBeOnTheScreen();
    expect(screen.getByText(texts.panel.title)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: texts.panel.add })).toBeOnTheScreen();
  });

  it('«Añadir una foto» abre la pantalla de la foto, sin preparar nada todavía', async () => {
    await openCapture();

    expect(screen.getByText(texts.capture.intro)).toBeOnTheScreen();
    expect(screen.getByText(texts.capture.cameraReason)).toBeOnTheScreen();
    expect(screen.queryByTestId('photo-preview')).toBeNull();
    expect(screen.queryByTestId('photo-discard')).toBeNull();
    expect(access).not.toHaveBeenCalled();
    expect(pick).not.toHaveBeenCalled();
  });
});

describe('Nueva foto · la galería', () => {
  it('elige una foto, la deja reducida y enseña la vista previa con lo que mide y pesa', async () => {
    await openCapture();

    await fireEvent.press(screen.getByTestId('photo-library'));

    expect(await screen.findByTestId('photo-preview')).toBeOnTheScreen();
    expect(screen.getByText('1600 × 1200 píxeles · 412 KB')).toBeOnTheScreen();
    expect(screen.getByLabelText(texts.capture.previewLabel)).toBeOnTheScreen();
    // La foto de salud solo existe en su fichero: la imagen no se guarda en la caché de imágenes (ni en memoria ni en disco).
    expect(screen.getByLabelText(texts.capture.previewLabel)).toHaveProp('cachePolicy', 'none');
    expect(pick).toHaveBeenCalledWith('library');
    // La galería es el selector del sistema: no se pide el permiso de la cámara.
    expect(access).not.toHaveBeenCalled();
    // La original del selector no se queda en la caché; la foto preparada, sí (es la que se enseña).
    expect(remove).toHaveBeenCalledWith(PICKED.uri);
    expect(remove).not.toHaveBeenCalledWith(READY_URI);
  });

  it('mientras prepara la foto lo dice y no deja lanzar otra a la vez', async () => {
    let finish: (encoder: PhotoEncoder) => void = () => undefined;
    openEncoder.mockReturnValue(
      new Promise<PhotoEncoder>((done) => {
        finish = done;
      }),
    );
    await openCapture();

    await fireEvent.press(screen.getByTestId('photo-library'));

    expect(await screen.findByText(texts.capture.preparing)).toBeOnTheScreen();
    expect(screen.getByTestId('photo-camera')).toBeDisabled();
    expect(screen.getByTestId('photo-library')).toBeDisabled();
    await act(async () => {
      finish(readyEncoder());
    });
    expect(await screen.findByTestId('photo-preview')).toBeOnTheScreen();
    expect(screen.queryByText(texts.capture.preparing)).toBeNull();
    expect(screen.getByTestId('photo-library')).toBeEnabled();
  });

  it('si se sale de la pantalla mientras prepara, la foto que llega tarde se borra y no queda suelta', async () => {
    let finish: (encoder: PhotoEncoder) => void = () => undefined;
    openEncoder.mockReturnValue(
      new Promise<PhotoEncoder>((done) => {
        finish = done;
      }),
    );
    await openCapture();
    await fireEvent.press(screen.getByTestId('photo-library'));
    await screen.findByText(texts.capture.preparing);

    await testRouter.back();
    await waitFor(() => {
      expect(screen).toHavePathname('/client/progress');
    });
    expect(remove).not.toHaveBeenCalledWith(READY_URI);
    await act(async () => {
      finish(readyEncoder());
    });

    await waitFor(() => {
      expect(remove).toHaveBeenCalledWith(READY_URI);
    });
  });

  it('volverse atrás sin elegir no cambia nada', async () => {
    pick.mockResolvedValue(null);
    await openCapture();

    await fireEvent.press(screen.getByTestId('photo-library'));

    await waitFor(() => {
      expect(pick).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByTestId('photo-preview')).toBeNull();
    expect(useToastStore.getState().toast).toBeNull();
  });

  it('una foto nueva sustituye a la anterior y borra su fichero', async () => {
    await openCapture();
    await fireEvent.press(screen.getByTestId('photo-library'));
    await screen.findByTestId('photo-preview');
    const second = 'file:///cache/ImageManipulator/second.jpg';
    openEncoder.mockImplementation(() => Promise.resolve(readyEncoder(second)));

    await fireEvent.press(screen.getByTestId('photo-library'));

    await waitFor(() => {
      expect(remove).toHaveBeenCalledWith(READY_URI);
    });
    expect(remove).not.toHaveBeenCalledWith(second);
    expect(screen.getAllByTestId('photo-preview')).toHaveLength(1);
  });

  it('«Descartar la foto» la quita y borra su fichero', async () => {
    await openCapture();
    await fireEvent.press(screen.getByTestId('photo-library'));
    await screen.findByTestId('photo-preview');

    await fireEvent.press(screen.getByTestId('photo-discard'));

    expect(screen.queryByTestId('photo-preview')).toBeNull();
    expect(screen.queryByTestId('photo-discard')).toBeNull();
    expect(remove).toHaveBeenCalledWith(READY_URI);
  });

  it('al salir de la pantalla borra la foto que quedara', async () => {
    await openCapture();
    await fireEvent.press(screen.getByTestId('photo-library'));
    await screen.findByTestId('photo-preview');
    expect(remove).not.toHaveBeenCalledWith(READY_URI);

    await testRouter.back();
    await waitFor(() => {
      expect(screen).toHavePathname('/client/progress');
    });

    expect(remove).toHaveBeenCalledWith(READY_URI);
  });
});

describe('Nueva foto · la cámara', () => {
  it('con el permiso dado hace la foto y la deja lista', async () => {
    await openCapture();

    await fireEvent.press(screen.getByTestId('photo-camera'));

    expect(await screen.findByTestId('photo-preview')).toBeOnTheScreen();
    expect(access).toHaveBeenCalledTimes(1);
    expect(pick).toHaveBeenCalledWith('camera');
  });

  it('con el permiso denegado lo explica, ofrece la galería y no abre la cámara', async () => {
    access.mockResolvedValue('denied');
    await openCapture();

    await fireEvent.press(screen.getByTestId('photo-camera'));

    expect(await screen.findByText(texts.capture.notice.denied)).toBeOnTheScreen();
    expect(screen.queryByTestId('photo-open-settings')).toBeNull();
    expect(pick).not.toHaveBeenCalled();
    expect(screen.getByTestId('photo-library')).toBeEnabled();
  });

  it('con el permiso bloqueado manda a los ajustes del móvil', async () => {
    access.mockResolvedValue('blocked');
    await openCapture();

    await fireEvent.press(screen.getByTestId('photo-camera'));

    expect(await screen.findByText(texts.capture.notice.blocked)).toBeOnTheScreen();
    expect(pick).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: texts.capture.openSettings }));
    expect(settings).toHaveBeenCalledTimes(1);
  });

  it('el aviso de la cámara desaparece al conseguir una foto de la galería', async () => {
    access.mockResolvedValue('denied');
    await openCapture();
    await fireEvent.press(screen.getByTestId('photo-camera'));
    await screen.findByTestId('photo-camera-notice');

    await fireEvent.press(screen.getByTestId('photo-library'));

    expect(await screen.findByTestId('photo-preview')).toBeOnTheScreen();
    expect(screen.queryByTestId('photo-camera-notice')).toBeNull();
  });
});

describe('Nueva foto · los fallos', () => {
  it('si no se puede abrir la cámara o la galería avisa con el texto de su código y «Reintentar» lo vuelve a pedir', async () => {
    pick.mockRejectedValueOnce(new AppError('photo_unavailable'));
    await openCapture();

    await fireEvent.press(screen.getByTestId('photo-library'));

    const toast = await screen.findByTestId('toast');
    expect(within(toast).getByText(errorsTexts.photo_unavailable)).toBeOnTheScreen();
    expect(screen.queryByTestId('photo-preview')).toBeNull();

    await fireEvent.press(within(toast).getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByTestId('photo-preview')).toBeOnTheScreen();
    expect(pick).toHaveBeenCalledTimes(2);
  });

  it('si la foto no cabe ni a la peor calidad, lo dice sin ofrecer «Reintentar» (repetir no lo arregla)', async () => {
    openEncoder.mockResolvedValue({
      save: jest.fn(() =>
        Promise.resolve({ uri: READY_URI, width: 1600, height: 1200, bytes: 5_000_000 }),
      ),
      close: jest.fn(),
    });
    await openCapture();

    await fireEvent.press(screen.getByTestId('photo-library'));

    const toast = await screen.findByTestId('toast');
    expect(within(toast).getByText(errorsTexts.photo_too_large)).toBeOnTheScreen();
    expect(within(toast).queryByRole('button', { name: 'Reintentar' })).toBeNull();
    expect(screen.queryByTestId('photo-preview')).toBeNull();
  });
});
