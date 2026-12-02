import { renderHook } from '@testing-library/react-native';
import { useFonts } from 'expo-font';

import { FONT_SOURCES, useAppFonts } from '../fonts';

jest.mock('expo-font', () => ({ useFonts: jest.fn() }));

const mockUseFonts = jest.mocked(useFonts);

describe('useAppFonts', () => {
  it('pide al sistema todas las caras del diseño', async () => {
    mockUseFonts.mockReturnValue([false, null]);

    await renderHook(() => useAppFonts());

    expect(mockUseFonts).toHaveBeenCalledWith(FONT_SOURCES);
  });

  it('no está listo mientras cargan', async () => {
    mockUseFonts.mockReturnValue([false, null]);

    const { result } = await renderHook(() => useAppFonts());

    expect(result.current).toEqual({ ready: false, error: null });
  });

  it('está listo cuando han cargado', async () => {
    mockUseFonts.mockReturnValue([true, null]);

    const { result } = await renderHook(() => useAppFonts());

    expect(result.current).toEqual({ ready: true, error: null });
  });

  it('si fallan sigue adelante con la fuente del sistema y entrega el error', async () => {
    const failure = new Error('no se pudo cargar');
    mockUseFonts.mockReturnValue([false, failure]);

    const { result } = await renderHook(() => useAppFonts());

    expect(result.current).toEqual({ ready: true, error: failure });
  });
});
