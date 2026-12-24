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
import { UploadCancelledError } from '@/core/supabase/upload-cancelled-error';
import { toLocalDate } from '@/core/utils/local-date';
import { LOADING_SESSION } from '@/features/auth/domain/session-state';
import { useRecoveryStore } from '@/features/auth/hooks/recovery-store';
import { useSessionStore } from '@/features/auth/hooks/session-store';
import { fakeAuthSession } from '@/features/auth/testing/fake-auth-client';
import { useToastStore } from '@/features/feedback/hooks/toast-store';
import { linksRepository } from '@/features/links/data/links-repository';
import { onboardingRepository } from '@/features/onboarding/data/onboarding-repository';
import { photoConsentRepository } from '@/features/photos/data/photo-consent-repository';
import { photosRepository, type SavePhotoInput } from '@/features/photos/data/photos-repository';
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
// Guardar en la cuenta (T7.2): el repositorio de las fotos y el del consentimiento se sustituyen; los hooks y la pantalla son reales.
jest.mock('@/features/photos/data/photos-repository', () => ({
  photosRepository: { save: jest.fn(), list: jest.fn(), signedUrl: jest.fn(), remove: jest.fn() },
}));
jest.mock('@/features/photos/data/photo-consent-repository', () => ({
  photoConsentRepository: { isGranted: jest.fn(), grant: jest.fn() },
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
const photos = jest.mocked(photosRepository);
const consent = jest.mocked(photoConsentRepository);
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
  captureBlocks.clear();
  pendingWrites.mockReset().mockResolvedValue(false);
  onboarding.readState.mockReset();
  links.myProfessional.mockReset().mockResolvedValue(null);
  today.activeDiet.mockReset().mockResolvedValue(null);
  measurements.weightHistory.mockReset().mockResolvedValue([]);
  photos.save.mockReset().mockResolvedValue(undefined);
  photos.list.mockReset().mockResolvedValue([]);
  consent.isGranted.mockReset().mockResolvedValue(true);
  consent.grant.mockReset().mockResolvedValue(undefined);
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
    // Sin fotos todavía, la galería lo dice (la lista ya se leyó, aunque vacía).
    expect(await screen.findByText(texts.gallery.empty.title)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: texts.panel.add })).toBeOnTheScreen();
  });

  it('«Añadir una foto» abre la pantalla de la foto, sin preparar nada todavía', async () => {
    await openCapture();

    expect(screen.getByText(texts.capture.intro)).toBeOnTheScreen();
    expect(screen.getByText(texts.capture.cameraReason)).toBeOnTheScreen();
    expect(screen.queryByTestId('photo-preview')).toBeNull();
    expect(screen.queryByTestId('photo-discard')).toBeNull();
    expect(captureBlocks.size).toBe(0);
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
    // Con la foto delante no se puede capturar la pantalla (T9.12).
    expect(captureBlocks.size).toBe(1);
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

/** Abre la pantalla de la foto y deja una foto preparada de la galería. */
async function openPreparedPhoto() {
  await openCapture();
  await fireEvent.press(screen.getByTestId('photo-library'));
  await screen.findByTestId('photo-preview');
}

/** Elige la postura y pulsa «Guardar la foto». */
async function choosePoseAndSave(pose: 'front' | 'side' | 'back' = 'side') {
  await fireEvent.press(await screen.findByTestId(`photo-pose-${pose}`));
  await fireEvent.press(screen.getByTestId('photo-save'));
}

/** El guardado que se queda esperando: da la entrada con la que se llamó y cómo terminarlo. */
function pendingSave() {
  const control: {
    input: SavePhotoInput | undefined;
    finish: () => void;
    fail: (error: unknown) => void;
  } = { input: undefined, finish: () => undefined, fail: () => undefined };
  photos.save.mockImplementationOnce(
    (input) =>
      new Promise<void>((done, reject) => {
        control.input = input;
        control.finish = done;
        control.fail = reject;
      }),
  );
  return control;
}

describe('Nueva foto · el permiso de las fotos (T7.2)', () => {
  it('sin permiso dado lo pide antes de guardar y no enseña el formulario', async () => {
    consent.isGranted.mockResolvedValue(false);
    await openPreparedPhoto();

    expect(await screen.findByTestId('photo-consent')).toBeOnTheScreen();
    expect(screen.getByText(texts.save.consent.body)).toBeOnTheScreen();
    expect(screen.queryByTestId('photo-save-form')).toBeNull();
    expect(screen.queryByTestId('photo-save')).toBeNull();
    expect(consent.isGranted).toHaveBeenCalledWith('cli-1');
  });

  it('«Doy mi permiso» lo registra y enseña el formulario sin volver a leerlo', async () => {
    consent.isGranted.mockResolvedValue(false);
    await openPreparedPhoto();

    await fireEvent.press(await screen.findByTestId('photo-consent-grant'));

    expect(await screen.findByTestId('photo-save-form')).toBeOnTheScreen();
    expect(consent.grant).toHaveBeenCalledTimes(1);
    expect(consent.isGranted).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('photo-consent')).toBeNull();
  });

  it('si no se pudo registrar, avisa con «Reintentar» y se sigue pidiendo el permiso', async () => {
    consent.isGranted.mockResolvedValue(false);
    consent.grant.mockRejectedValueOnce(new AppError('network'));
    await openPreparedPhoto();

    await fireEvent.press(await screen.findByTestId('photo-consent-grant'));

    const toast = await screen.findByTestId('toast');
    expect(within(toast).getByText(errorsTexts.network)).toBeOnTheScreen();
    expect(screen.getByTestId('photo-consent')).toBeOnTheScreen();
    await fireEvent.press(within(toast).getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByTestId('photo-save-form')).toBeOnTheScreen();
    expect(consent.grant).toHaveBeenCalledTimes(2);
  });

  it('mientras no sabe si hay permiso no enseña ni el formulario ni la petición', async () => {
    consent.isGranted.mockReturnValue(new Promise<boolean>(() => undefined));
    await openPreparedPhoto();

    expect(await screen.findByText(texts.save.consent.checking)).toBeOnTheScreen();
    expect(screen.queryByTestId('photo-save-form')).toBeNull();
    expect(screen.queryByTestId('photo-consent')).toBeNull();
  });

  it('si no se pudo leer el permiso lo dice con su código y «Reintentar» lo vuelve a leer', async () => {
    consent.isGranted.mockRejectedValueOnce(new AppError('forbidden'));
    await openPreparedPhoto();

    expect(await screen.findByText(errorsTexts.forbidden)).toBeOnTheScreen();
    expect(screen.queryByTestId('photo-save-form')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: texts.save.consent.retry }));

    expect(await screen.findByTestId('photo-save-form')).toBeOnTheScreen();
    expect(consent.isGranted).toHaveBeenCalledTimes(2);
  });
});

describe('Nueva foto · el permiso retirado desde otro móvil (T9.3)', () => {
  it('al guardar lo dice, y la pantalla vuelve a pedir el permiso en vez de dejar un «Guardar» inútil', async () => {
    await openPreparedPhoto();
    await fireEvent.press(await screen.findByTestId('photo-pose-front'));
    consent.isGranted.mockResolvedValue(false);
    photos.save.mockRejectedValueOnce(new AppError('consent_missing'));

    await fireEvent.press(screen.getByTestId('photo-save'));

    expect(await screen.findByTestId('photo-consent')).toBeOnTheScreen();
    expect(screen.queryByTestId('photo-save-form')).toBeNull();
    const toast = within(screen.getByTestId('toast'));
    expect(toast.getByText(errorsTexts.consent_missing)).toBeOnTheScreen();
    expect(toast.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  });
});

describe('Nueva foto · el formulario de guardar (T7.2)', () => {
  it('con permiso dado enseña la postura (sin ninguna elegida) y el día de hoy', async () => {
    await openPreparedPhoto();

    expect(await screen.findByTestId('photo-save-form')).toBeOnTheScreen();
    expect(screen.queryByTestId('photo-consent')).toBeNull();
    for (const pose of ['front', 'side', 'back'] as const) {
      expect(screen.getByTestId(`photo-pose-${pose}`)).toBeOnTheScreen();
      expect(screen.getByRole('radio', { name: texts.save.pose[pose] })).toHaveProp(
        'accessibilityState',
        expect.objectContaining({ checked: false }),
      );
    }
    const day = toLocalDate();
    const [year, month, date] = day.split('-');
    expect(screen.getByTestId('photo-date')).toHaveProp('value', `${date}/${month}/${year}`);
  });

  it('sin elegir postura lo pide y no guarda nada', async () => {
    await openPreparedPhoto();

    await fireEvent.press(await screen.findByTestId('photo-save'));

    expect(await screen.findByText(texts.save.validation.poseRequired)).toBeOnTheScreen();
    expect(photos.save).not.toHaveBeenCalled();
  });

  it('un día que no existe, anterior al 2000 o que no ha llegado no se guarda', async () => {
    await openPreparedPhoto();
    await fireEvent.press(await screen.findByTestId('photo-pose-front'));
    const date = screen.getByTestId('photo-date');

    await fireEvent.changeText(date, '31/02/2026');
    await fireEvent.press(screen.getByTestId('photo-save'));
    expect(await screen.findByText(texts.save.validation.dateInvalid)).toBeOnTheScreen();

    await fireEvent.changeText(date, '31/12/1999');
    await fireEvent.press(screen.getByTestId('photo-save'));
    expect(await screen.findByText(texts.save.validation.dateRange)).toBeOnTheScreen();

    await fireEvent.changeText(date, '01/01/2100');
    await fireEvent.press(screen.getByTestId('photo-save'));
    expect(await screen.findByText(texts.save.validation.dateFuture)).toBeOnTheScreen();
    expect(photos.save).not.toHaveBeenCalled();
  });

  it('«Hoy» vuelve a poner el día de hoy', async () => {
    await openPreparedPhoto();
    const date = await screen.findByTestId('photo-date');
    await fireEvent.changeText(date, '01/01/2020');

    await fireEvent.press(screen.getByTestId('photo-today'));

    const [year, month, day] = toLocalDate().split('-');
    expect(screen.getByTestId('photo-date')).toHaveProp('value', `${day}/${month}/${year}`);
  });
});

describe('Nueva foto · guardarla en la cuenta (T7.2)', () => {
  it('guarda la foto preparada con su postura y su día, borra el fichero y enseña que está guardada', async () => {
    await openPreparedPhoto();

    await choosePoseAndSave('side');

    expect(await screen.findByTestId('photo-saved')).toBeOnTheScreen();
    expect(screen.getByText(texts.save.saved.title)).toBeOnTheScreen();
    expect(photos.save).toHaveBeenCalledTimes(1);
    const input = photos.save.mock.calls[0]?.[0];
    expect(input).toMatchObject({
      clientId: 'cli-1',
      photo: { uri: READY_URI, width: 1600, height: 1200, bytes: 412_000 },
      details: { pose: 'side', localDate: toLocalDate() },
    });
    expect(input?.photoId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(input?.signal).toBeInstanceOf(AbortSignal);
    // Ya está en la cuenta: el fichero del móvil se borra y la vista previa se va.
    expect(remove).toHaveBeenCalledWith(READY_URI);
    expect(screen.queryByTestId('photo-preview')).toBeNull();
    expect(screen.queryByTestId('photo-camera')).toBeNull();
  });

  it('enseña el avance mientras sube y no deja tocar nada hasta que termina', async () => {
    const upload = pendingSave();
    await openPreparedPhoto();

    await choosePoseAndSave('front');

    const bar = await screen.findByTestId('photo-progress');
    expect(within(bar).getByText(texts.save.uploading)).toBeOnTheScreen();
    expect(within(bar).getByText('0 %')).toBeOnTheScreen();
    expect(bar).toHaveProp('accessibilityValue', { min: 0, max: 100, now: 0 });
    expect(screen.getByTestId('photo-save')).toBeDisabled();
    expect(screen.getByTestId('photo-camera')).toBeDisabled();
    expect(screen.getByTestId('photo-library')).toBeDisabled();
    expect(screen.getByTestId('photo-discard')).toBeDisabled();
    expect(screen.getByTestId('photo-pose-back')).toBeDisabled();
    expect(screen.getByTestId('photo-today')).toBeDisabled();
    expect(screen.getByTestId('photo-date')).toBeDisabled();
    // El texto fijo es región viva (se anuncia una vez); el porcentaje no, porque cambia varias veces por segundo.
    expect(within(bar).getByText(texts.save.uploading)).toHaveProp(
      'accessibilityLiveRegion',
      'polite',
    );
    expect(within(bar).getByText('0 %')).not.toHaveProp('accessibilityLiveRegion');

    await act(async () => {
      upload.input?.onProgress?.({ sentBytes: 250, totalBytes: 1000 });
    });
    expect(within(screen.getByTestId('photo-progress')).getByText('25 %')).toBeOnTheScreen();
    expect(screen.getByTestId('photo-progress-bar')).toHaveStyle({ width: '25%' });
    expect(screen.getByTestId('photo-progress')).toHaveProp('accessibilityValue', {
      min: 0,
      max: 100,
      now: 25,
    });

    await act(async () => {
      upload.input?.onProgress?.({ sentBytes: 999, totalBytes: 1000 });
    });
    expect(within(screen.getByTestId('photo-progress')).getByText('99 %')).toBeOnTheScreen();
    expect(screen.queryByTestId('photo-saved')).toBeNull();

    await act(async () => {
      upload.finish();
    });
    expect(await screen.findByTestId('photo-saved')).toBeOnTheScreen();
    expect(screen.queryByTestId('photo-progress')).toBeNull();
  });

  it('si falla avisa con el texto de su código y «Reintentar» repite con la MISMA foto y el MISMO id', async () => {
    photos.save.mockRejectedValueOnce(new AppError('network'));
    await openPreparedPhoto();

    await choosePoseAndSave('back');

    const toast = await screen.findByTestId('toast');
    expect(within(toast).getByText(errorsTexts.network)).toBeOnTheScreen();
    // La foto y lo elegido siguen ahí, y se puede tocar de nuevo.
    expect(screen.getByTestId('photo-preview')).toBeOnTheScreen();
    expect(screen.getByTestId('photo-save')).toBeEnabled();
    expect(screen.queryByTestId('photo-progress')).toBeNull();
    expect(remove).not.toHaveBeenCalledWith(READY_URI);

    await fireEvent.press(within(toast).getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByTestId('photo-saved')).toBeOnTheScreen();
    expect(photos.save).toHaveBeenCalledTimes(2);
    const [first, second] = photos.save.mock.calls.map(([input]) => input);
    expect(second?.photoId).toBe(first?.photoId);
    expect(second?.details).toEqual(first?.details);
  });

  it('al reintentar el avance empieza otra vez desde 0 (no arrastra el del intento fallido)', async () => {
    const first = pendingSave();
    await openPreparedPhoto();
    await choosePoseAndSave('front');
    await screen.findByTestId('photo-progress');
    await act(async () => {
      first.input?.onProgress?.({ sentBytes: 600, totalBytes: 1000 });
    });
    expect(within(screen.getByTestId('photo-progress')).getByText('60 %')).toBeOnTheScreen();
    await act(async () => {
      first.fail(new AppError('network'));
    });
    const toast = await screen.findByTestId('toast');
    pendingSave();

    await fireEvent.press(within(toast).getByRole('button', { name: 'Reintentar' }));

    const bar = await screen.findByTestId('photo-progress');
    expect(within(bar).getByText('0 %')).toBeOnTheScreen();
    expect(screen.getByTestId('photo-progress-bar')).toHaveStyle({ width: '0%' });
  });

  it('un fallo que repetir no arregla no ofrece «Reintentar»', async () => {
    photos.save.mockRejectedValueOnce(new AppError('forbidden'));
    await openPreparedPhoto();

    await choosePoseAndSave();

    const toast = await screen.findByTestId('toast');
    expect(within(toast).getByText(errorsTexts.forbidden)).toBeOnTheScreen();
    expect(within(toast).queryByRole('button', { name: 'Reintentar' })).toBeNull();
    expect(screen.queryByTestId('photo-saved')).toBeNull();
  });

  it('el mismo botón vuelve a guardar tras un fallo, con el mismo id', async () => {
    photos.save.mockRejectedValueOnce(new AppError('server'));
    await openPreparedPhoto();
    await choosePoseAndSave('front');
    await screen.findByTestId('toast');

    await fireEvent.press(screen.getByTestId('photo-save'));

    expect(await screen.findByTestId('photo-saved')).toBeOnTheScreen();
    const [first, second] = photos.save.mock.calls.map(([input]) => input);
    expect(second?.photoId).toBe(first?.photoId);
  });

  it('otra foto lleva otro id (la identidad es la de la foto, no la de la pantalla)', async () => {
    photos.save.mockRejectedValueOnce(new AppError('network'));
    await openPreparedPhoto();
    await choosePoseAndSave('front');
    await screen.findByTestId('toast');
    const other = 'file:///cache/ImageManipulator/other.jpg';
    openEncoder.mockImplementation(() => Promise.resolve(readyEncoder(other)));
    await fireEvent.press(screen.getByTestId('photo-library'));
    await waitFor(() => {
      expect(remove).toHaveBeenCalledWith(READY_URI);
    });

    await fireEvent.press(screen.getByTestId('photo-save'));

    await screen.findByTestId('photo-saved');
    const [first, second] = photos.save.mock.calls.map(([input]) => input);
    expect(second?.photo.uri).toBe(other);
    expect(second?.photoId).not.toBe(first?.photoId);
  });

  it('«Añadir otra» deja la pantalla lista para otra foto, que se guarda con otro id', async () => {
    await openPreparedPhoto();
    await choosePoseAndSave('front');
    await screen.findByTestId('photo-saved');

    await fireEvent.press(screen.getByTestId('photo-another'));

    expect(screen.queryByTestId('photo-saved')).toBeNull();
    expect(screen.queryByTestId('photo-preview')).toBeNull();
    expect(screen.getByTestId('photo-camera')).toBeEnabled();
    await fireEvent.press(screen.getByTestId('photo-library'));
    await screen.findByTestId('photo-preview');
    // El formulario empieza limpio: otra foto, otra postura por elegir.
    await choosePoseAndSave('back');
    await screen.findByTestId('photo-saved');
    const [first, second] = photos.save.mock.calls.map(([input]) => input);
    expect(second?.photoId).not.toBe(first?.photoId);
    expect(second?.details.pose).toBe('back');
  });

  it('«Hecho» vuelve a «Progreso»', async () => {
    await openPreparedPhoto();
    await choosePoseAndSave();
    await screen.findByTestId('photo-saved');

    await fireEvent.press(screen.getByTestId('photo-done'));

    await waitFor(() => {
      expect(screen).toHavePathname('/client/progress');
    });
  });

  it('salir mientras sube cancela la subida y no avisa de ningún fallo', async () => {
    const upload = pendingSave();
    await openPreparedPhoto();
    await choosePoseAndSave('front');
    await screen.findByTestId('photo-progress');
    expect(upload.input?.signal?.aborted).toBe(false);

    await testRouter.back();
    await waitFor(() => {
      expect(screen).toHavePathname('/client/progress');
    });

    expect(upload.input?.signal?.aborted).toBe(true);
    await act(async () => {
      upload.fail(new UploadCancelledError());
    });
    expect(useToastStore.getState().toast).toBeNull();
    // El fichero se borra al salir, que es lo que se estaba leyendo.
    expect(remove).toHaveBeenCalledWith(READY_URI);
  });

  it('un «Reintentar» que se pulsa con la pantalla ya cerrada no sube nada (la foto ya no existe)', async () => {
    photos.save.mockRejectedValueOnce(new AppError('network'));
    await openPreparedPhoto();
    await choosePoseAndSave('front');
    const toast = await screen.findByTestId('toast');
    await testRouter.back();
    await waitFor(() => {
      expect(screen).toHavePathname('/client/progress');
    });

    await fireEvent.press(within(toast).getByRole('button', { name: 'Reintentar' }));

    expect(photos.save).toHaveBeenCalledTimes(1);
  });

  it('si la subida falla ya fuera de la pantalla, el aviso sale igualmente pero sin «Reintentar» (no hay foto)', async () => {
    const upload = pendingSave();
    await openPreparedPhoto();
    await choosePoseAndSave('front');
    await screen.findByTestId('photo-progress');
    await testRouter.back();
    await waitFor(() => {
      expect(screen).toHavePathname('/client/progress');
    });

    await act(async () => {
      upload.fail(new AppError('server'));
    });

    const toast = await screen.findByTestId('toast');
    expect(within(toast).getByText(errorsTexts.server)).toBeOnTheScreen();
    expect(within(toast).queryByRole('button', { name: 'Reintentar' })).toBeNull();
  });
});
