import { useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { logger } from '@/core/logging';
import type { DeviceReminder } from '@/core/notifications';
import { toLocalDate } from '@/core/utils/local-date';

import type { ReminderKind } from '../domain/reminder';
import { buildSchedule } from '../domain/schedule';
import { applyReminders, clearReminders } from './apply-reminders';
import { useRefreshReminders, useReminderDays, useReminders } from './use-reminders';

/** Los textos del aviso: genéricos, porque se ven con el móvil bloqueado. */
function useNotificationText(): (kind: ReminderKind) => { title: string; body: string } {
  const { t } = useTranslation(['reminders']);
  return useMemo(
    () => (kind) => ({
      title: t(`reminders:notification.${kind}.title`),
      body: t(`reminders:notification.${kind}.body`),
    }),
    [t],
  );
}

/**
 * Mantiene programados en este móvil los recordatorios del cliente (T8.10, ADR 0079): al abrir la app, al volver a primer plano y cuando
 * cambian los recordatorios o los días del plan. Mientras falte algún dato no toca nada: lo que ya estaba programado sigue sonando. Un fallo
 * se registra sin enseñarse y se reintenta en la siguiente vuelta a primer plano.
 */
export function useReminderSchedule(): void {
  const { t } = useTranslation(['reminders']);
  const text = useNotificationText();
  const channelName = t('reminders:channel');
  // Un objeto nuevo en cada vuelta a primer plano: repite el intento aunque el día sea el mismo.
  const [moment, setMoment] = useState(() => ({ today: toLocalDate() }));
  const reminders = useReminders().data;
  const days = useReminderDays(moment.today);
  const refresh = useRefreshReminders();

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setMoment({ today: toLocalDate() });
        refresh();
      }
    });
    return () => {
      subscription.remove();
    };
  }, [refresh]);

  useEffect(() => {
    if (reminders === undefined || days === undefined) {
      return;
    }
    const wanted = buildSchedule(reminders, days).map(
      ({ kind, time, weekday }): DeviceReminder => ({
        id: `${kind}:${time}:${weekday ?? 'daily'}`,
        ...text(kind),
        hour: Number(time.slice(0, 2)),
        minute: Number(time.slice(3)),
        weekday,
        // Pulsarlo abre la pantalla de lo que recuerda (T8.11, ADR 0080).
        data: { reminder: kind },
      }),
    );
    applyReminders(wanted, channelName).catch((error: unknown) => {
      logger.warn('reminders.schedule_failed', error);
    });
  }, [channelName, days, moment, reminders, text]);
}

/** Con `away` (nadie con sesión de cliente en esta app) quita los recordatorios del móvil: no deben sonarle a la siguiente persona. */
export function useClearRemindersWhen(away: boolean): void {
  useEffect(() => {
    if (away) {
      clearReminders().catch((error: unknown) => {
        logger.warn('reminders.clear_failed', error);
      });
    }
  }, [away]);
}
