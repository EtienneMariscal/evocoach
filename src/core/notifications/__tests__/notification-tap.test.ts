import { renderHook } from '@testing-library/react-native';
import { clearLastNotificationResponse, useLastNotificationResponse } from 'expo-notifications';

import { clearNotificationTap, useNotificationTap } from '../notification-tap';

// La suite sustituye este adaptador por uno vacío (`jest-setup.ts`): aquí se prueba el de verdad.
jest.unmock('@/core/notifications/notification-tap');
jest.mock('expo-notifications', () => ({
  clearLastNotificationResponse: jest.fn(),
  useLastNotificationResponse: jest.fn(),
}));

const last = jest.mocked(useLastNotificationResponse);

const response = (data: unknown) => ({
  actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
  notification: { date: 1, request: { identifier: 'a', content: { data } } },
});

const setLast = (value: unknown) => {
  last.mockReturnValue(value as never);
};

describe('useNotificationTap', () => {
  it.each([
    ['mientras no se sabe', undefined],
    ['si no se ha pulsado ninguno', null],
  ])('%s es `null`', async (_name, value) => {
    setLast(value);
    const { result } = await renderHook(() => useNotificationTap());
    expect(result.current).toBeNull();
  });

  it('da los datos del aviso pulsado y el mismo objeto hasta que haya otro', async () => {
    setLast(response({ notificationId: 'n-1' }));
    const { result, rerender } = await renderHook(() => useNotificationTap());
    const first = result.current;
    expect(first).toEqual({ data: { notificationId: 'n-1' } });

    await rerender(undefined);
    expect(result.current).toBe(first);

    setLast(response({ reminder: 'meal' }));
    await rerender(undefined);
    expect(result.current).toEqual({ data: { reminder: 'meal' } });
  });
});

it('clearNotificationTap olvida la pulsación en el módulo', () => {
  clearNotificationTap();
  expect(clearLastNotificationResponse).toHaveBeenCalledTimes(1);
});
