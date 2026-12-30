import { useRouter } from 'expo-router';
import { useState } from 'react';

import { useTranslation } from '@/core/i18n';
import { mayBlockAutostart } from '@/core/notifications';
import { toLocalDate } from '@/core/utils/local-date';
import { QueryStatus, useRefreshErrorToast } from '@/features/feedback';
import { Box, Button, Card, ListItem, Screen, StackHeader, Text } from '@/ui/primitives';

import { MAX_REMINDERS, WEEKDAYS, type Reminder, type Weekday } from '../domain/reminder';
import { soundingDays, type ReminderDays } from '../domain/schedule';
import { useReminderPermission } from '../hooks/use-reminder-permission';
import { useReminderDays, useReminders } from '../hooks/use-reminders';

/** En los móviles que no arrancan una app cerrada, el permiso no basta para que suenen: se dice dónde se cambia (ADR 0103). */
function AutostartNotice({ onOpenSettings }: { readonly onOpenSettings: () => void }) {
  const { t } = useTranslation(['reminders', 'notifications']);
  return (
    <Card testID="reminders-autostart">
      <Text>{t('reminders:autostart')}</Text>
      <Button
        testID="reminders-autostart-action"
        variant="secondary"
        label={t('notifications:settings.open')}
        onPress={onOpenSettings}
      />
    </Card>
  );
}

/** Sin el permiso del sistema no suena ninguno: se dice aquí y se puede activar en el momento. */
function PermissionNotice() {
  const { t } = useTranslation(['reminders', 'notifications']);
  const { permission, enable, openSettings } = useReminderPermission();
  if (permission === null) {
    return null;
  }
  if (permission === 'granted') {
    return mayBlockAutostart() ? <AutostartNotice onOpenSettings={openSettings} /> : null;
  }
  const blocked = permission === 'blocked';
  return (
    <Card testID="reminders-permission">
      <Text tone="danger" accessibilityLiveRegion="polite">
        {t('reminders:permission.off')}
      </Text>
      <Button
        testID="reminders-permission-action"
        label={blocked ? t('notifications:settings.open') : t('notifications:ask.enable')}
        onPress={() => {
          if (blocked) {
            openSettings();
          } else {
            void enable();
          }
        }}
      />
    </Card>
  );
}

function useDaysText() {
  const { t } = useTranslation(['reminders']);
  return (reminder: Reminder, days: ReminderDays | undefined): string => {
    if (!reminder.enabled) {
      return t('reminders:days.off');
    }
    // Mientras no se conozca el plan, se enseñan los días elegidos.
    const sounding: readonly Weekday[] =
      days === undefined ? (reminder.weekdays ?? WEEKDAYS) : soundingDays(reminder, days);
    if (days === undefined && reminder.kind === 'checkin') {
      return t('reminders:days.checkin');
    }
    // El de peso no depende del plan: siempre tiene los días elegidos.
    if (sounding.length === 0 && reminder.kind !== 'weight') {
      return t(`reminders:silent.${reminder.kind}`);
    }
    return sounding.length === WEEKDAYS.length
      ? t('reminders:days.every')
      : sounding.map((day) => t(`reminders:weekdays.${day}`)).join(', ');
  };
}

/**
 * Los recordatorios del cliente (T8.10, ADR 0079): qué recuerda cada uno, a qué hora y qué días sonará de verdad con el plan que tiene ahora
 * (si no va a sonar, dice por qué). Se programan en el móvil y suenan sin conexión; crearlos o cambiarlos sí la necesita.
 */
export function RemindersScreen() {
  const { t } = useTranslation(['reminders']);
  const router = useRouter();
  const reminders = useReminders();
  useRefreshErrorToast(reminders);
  const [today] = useState(() => toLocalDate());
  const days = useReminderDays(today);
  const daysText = useDaysText();
  const list = reminders.data;

  return (
    <>
      <StackHeader title={t('reminders:title')} />
      <Screen>
        <Text tone="secondary">{t('reminders:description')}</Text>
        <PermissionNotice />
        {list === undefined ? (
          <QueryStatus
            query={reminders}
            loadingMessage={t('reminders:loading')}
            retryLabel={t('reminders:retry')}
          />
        ) : (
          <>
            {list.length === 0 ? (
              <Text testID="reminders-empty">{t('reminders:empty')}</Text>
            ) : (
              <Box>
                {list.map((reminder) => (
                  <ListItem
                    key={reminder.id}
                    testID={`reminder-${reminder.id}`}
                    title={t('reminders:row.title', {
                      kind: t(`reminders:kinds.${reminder.kind}`),
                      time: reminder.time,
                    })}
                    subtitle={daysText(reminder, days)}
                    accessibilityHint={t('reminders:row.hint')}
                    onPress={() => {
                      router.push({
                        pathname: '/client/reminders/[id]',
                        params: { id: reminder.id },
                      });
                    }}
                  />
                ))}
              </Box>
            )}
            {list.length >= MAX_REMINDERS ? (
              <Text tone="secondary" testID="reminders-full">
                {t('reminders:full', { count: MAX_REMINDERS })}
              </Text>
            ) : (
              <Button
                testID="reminders-add"
                label={t('reminders:add')}
                onPress={() => {
                  router.push('/client/reminders/new');
                }}
              />
            )}
          </>
        )}
      </Screen>
    </>
  );
}
