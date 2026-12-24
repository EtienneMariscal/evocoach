/** Las claves con las que alguna pantalla tiene bloqueadas las capturas: `jest-setup` sustituye `expo-screen-capture` por esto (T9.12). */
export const captureBlocks = new Set<string>();

export const fakeScreenCapture = {
  preventScreenCaptureAsync: jest.fn((key: string) => {
    captureBlocks.add(key);
    return Promise.resolve();
  }),
  allowScreenCaptureAsync: jest.fn((key: string) => {
    captureBlocks.delete(key);
    return Promise.resolve();
  }),
};
