import { act, renderHook } from '@testing-library/react-native';

import { logger } from '@/core/logging';
import { captureBlocks, fakeScreenCapture } from '@/testing/screen-capture';

import { RELEASE_DELAY_MS, usePreventScreenCapture } from '../screen-capture';

const { preventScreenCaptureAsync, allowScreenCaptureAsync } = fakeScreenCapture;

function guard(active: boolean) {
  return renderHook((props: { active: boolean }) => usePreventScreenCapture(props.active), {
    initialProps: { active },
  });
}

async function wait(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  jest.useFakeTimers();
  captureBlocks.clear();
  preventScreenCaptureAsync.mockClear();
  allowScreenCaptureAsync.mockClear();
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('usePreventScreenCapture', () => {
  it('bloquea mientras está activo y no hace nada si no lo está', async () => {
    await guard(false);
    expect(preventScreenCaptureAsync).not.toHaveBeenCalled();

    const { rerender } = await guard(true);
    expect(captureBlocks.size).toBe(1);

    await rerender({ active: true });
    expect(preventScreenCaptureAsync).toHaveBeenCalledTimes(1);
  });

  it('al dejar de estar activo lo levanta cuando ha terminado la animación de salida, no antes', async () => {
    const { rerender } = await guard(true);

    await rerender({ active: false });
    await wait(RELEASE_DELAY_MS - 1);
    expect(captureBlocks.size).toBe(1);

    await wait(1);
    expect(captureBlocks.size).toBe(0);
  });

  it('al desmontarse también lo levanta', async () => {
    const { unmount } = await guard(true);

    await unmount();
    await wait(RELEASE_DELAY_MS);

    expect(captureBlocks.size).toBe(0);
  });

  it('con dos fotos a la vez sigue bloqueado hasta que se va la última', async () => {
    const first = await guard(true);
    const second = await guard(true);
    expect(captureBlocks.size).toBe(2);

    await first.unmount();
    await wait(RELEASE_DELAY_MS);
    expect(captureBlocks.size).toBe(1);

    await second.unmount();
    await wait(RELEASE_DELAY_MS);
    expect(captureBlocks.size).toBe(0);
  });

  it('volver enseguida a la foto no la deja sin bloquear cuando vence el plazo de la salida anterior', async () => {
    const { rerender } = await guard(true);

    await rerender({ active: false });
    await wait(RELEASE_DELAY_MS / 2);
    await rerender({ active: true });
    await wait(RELEASE_DELAY_MS);

    expect(captureBlocks.size).toBe(1);
  });

  it('si el móvil no puede bloquear o desbloquear, lo registra y la pantalla sigue', async () => {
    const error = jest.spyOn(logger, 'error').mockImplementation(() => undefined);
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const noBlock = new Error('sin actividad');
    const noRelease = new Error('sin actividad al salir');
    preventScreenCaptureAsync.mockRejectedValueOnce(noBlock);
    allowScreenCaptureAsync.mockRejectedValueOnce(noRelease);

    const { unmount } = await guard(true);
    await wait(0);
    expect(error).toHaveBeenCalledWith('media.capture_block_failed', noBlock);

    await unmount();
    await wait(RELEASE_DELAY_MS);
    expect(warn).toHaveBeenCalledWith('media.capture_release_failed', noRelease);
  });
});
