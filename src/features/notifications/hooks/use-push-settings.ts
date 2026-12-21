import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { logger } from '@/core/logging';
import {
  getPushPermission,
  openNotificationSettings,
  requestPushPermission,
} from '@/core/notifications';
import { useSessionUser } from '@/features/auth';
import { useToast } from '@/features/feedback';

import { pushCardView, type PushCardView, type PushPermissionState } from '../domain/push-card';
import { usePushRegistration } from './push-registration-store';
import { registerPushToken } from './register-push-token';

/**
 * Lo que necesita la tarjeta de avisos de los ajustes (T8.5, ADR 0074): en qué estado está (`view`), pedir el permiso en ese momento y
 * registrar el dispositivo (`enable`, que también reintenta el registro si el permiso ya estaba dado) y abrir los ajustes del móvil. El permiso se
 * vuelve a leer cada vez que la app pasa a primer plano: la persona pudo activarlo en los ajustes del sistema y volver.
 */
export function usePushSettings(): {
  readonly view: PushCardView;
  readonly busy: boolean;
  readonly enable: () => Promise<void>;
  readonly openSettings: () => void;
} {
  const { t } = useTranslation(['notifications']);
  const channelName = t('notifications:channel.name');
  const userId = useSessionUser()?.id;
  const { showError } = useToast();
  const registration = usePushRegistration((state) => state.status);
  const [permission, setPermission] = useState<PushPermissionState>('loading');
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      setPermission(await getPushPermission());
    } catch (error) {
      logger.warn('notifications.permission_read_failed', error);
      setPermission('unavailable');
    }
  }, []);

  useEffect(() => {
    void refresh();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refresh();
      }
    });
    return () => {
      subscription.remove();
    };
  }, [refresh]);

  const enable = useCallback(
    async function attempt(): Promise<void> {
      if (userId === undefined) {
        return;
      }
      setBusy(true);
      try {
        const result = await requestPushPermission(channelName);
        setPermission(result);
        if (result === 'granted') {
          await registerPushToken(userId, channelName);
        }
      } catch (error) {
        showError(error, {
          onRetry: () => {
            void attempt();
          },
        });
      } finally {
        setBusy(false);
      }
    },
    [channelName, showError, userId],
  );

  const openSettings = useCallback(() => {
    openNotificationSettings().catch((error: unknown) => {
      logger.warn('notifications.open_settings_failed', error);
    });
  }, []);

  return { view: pushCardView(permission, registration), busy, enable, openSettings };
}
