import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { logger } from '@/core/logging';
import {
  getPushPermission,
  openNotificationSettings,
  requestPushPermission,
  type PushPermission,
} from '@/core/notifications';
import { useToast } from '@/features/feedback';

import { reapplyReminders } from './apply-reminders';

/**
 * El permiso de avisos de este móvil, para la pantalla de recordatorios (T8.10): sin él no suena ninguno. `null` mientras no se sepa. Se
 * vuelve a leer al volver a primer plano, porque se puede activar en los ajustes del sistema.
 */
export function useReminderPermission() {
  const { t } = useTranslation(['notifications']);
  const channelName = t('notifications:channel.name');
  const { showError } = useToast();
  const [permission, setPermission] = useState<PushPermission | null>(null);

  useEffect(() => {
    const refresh = async (): Promise<void> => {
      try {
        setPermission(await getPushPermission());
      } catch (error) {
        logger.warn('reminders.permission_read_failed', error);
      }
    };
    void refresh();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void refresh();
      }
    });
    return () => {
      subscription.remove();
    };
  }, []);

  const enable = useCallback(async (): Promise<void> => {
    try {
      const result = await requestPushPermission(channelName);
      setPermission(result);
      if (result === 'granted') {
        await reapplyReminders();
      }
    } catch (error) {
      showError(error);
    }
  }, [channelName, showError]);

  const openSettings = useCallback(() => {
    openNotificationSettings().catch((error: unknown) => {
      logger.warn('reminders.open_settings_failed', error);
    });
  }, []);

  return { permission, enable, openSettings };
}
