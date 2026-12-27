import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';

import { useTranslation } from '@/core/i18n';
import { routeParam } from '@/core/utils/route-param';
import { QueryStatus, useRefreshErrorToast, useToast } from '@/features/feedback';
import {
  Box,
  Button,
  Checkbox,
  Input,
  RadioOption,
  Screen,
  StackHeader,
  Text,
} from '@/ui/primitives';

import {
  NEW_REMINDER,
  REMINDER_KINDS,
  WEEKDAYS,
  choosesWeekdays,
  parseReminder,
  toReminderDraft,
  toggleWeekday,
  type Reminder,
  type ReminderDraft,
} from '../domain/reminder';
import { useReminders, useRemoveReminder, useSaveReminder } from '../hooks/use-reminders';

function ReminderForm({ reminder }: { reminder: Reminder | null }) {
  const { t } = useTranslation(['reminders']);
  const router = useRouter();
  const { showError } = useToast();
  const saving = useSaveReminder(reminder?.id ?? null);
  const removing = useRemoveReminder();
  const [draft, setDraft] = useState<ReminderDraft>(() =>
    reminder === null ? NEW_REMINDER : toReminderDraft(reminder),
  );
  // Los errores salen al intentar guardar, no mientras se escribe la hora por primera vez.
  const [tried, setTried] = useState(false);
  const mounted = useRef(true);
  // Una escritura a la vez: `isPending` llega con el siguiente dibujo y dos pulsaciones seguidas cabrían antes.
  const writing = useRef(false);
  const busy = saving.isPending || removing.isPending;
  const parsed = parseReminder(draft);
  const errors = tried && !parsed.ok ? parsed.errors : null;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const write = async (work: () => Promise<unknown>): Promise<void> => {
    if (writing.current) {
      return;
    }
    writing.current = true;
    try {
      await work();
      if (mounted.current) {
        router.back();
      }
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void write(work);
        },
      });
    } finally {
      writing.current = false;
    }
  };

  return (
    <Screen>
      <Box gap={1}>
        <Text variant="heading">{t('reminders:form.kind')}</Text>
        <Box accessibilityRole="radiogroup" accessibilityLabel={t('reminders:form.kind')}>
          {REMINDER_KINDS.map((kind) => (
            <RadioOption
              key={kind}
              testID={`reminder-kind-${kind}`}
              label={t(`reminders:kinds.${kind}`)}
              description={t(`reminders:form.when.${kind}`)}
              selected={draft.kind === kind}
              disabled={busy}
              onSelect={() => {
                setDraft((previous) => ({ ...previous, kind }));
              }}
            />
          ))}
        </Box>
      </Box>
      <Input
        testID="reminder-time"
        label={t('reminders:form.time')}
        helper={t('reminders:form.timeHint')}
        value={draft.time}
        onChangeText={(time) => {
          setDraft((previous) => ({ ...previous, time }));
        }}
        disabled={busy}
        inputMode="numeric"
        maxLength={5}
        error={errors?.time === undefined ? undefined : t(`reminders:validation.${errors.time}`)}
      />
      {choosesWeekdays(draft.kind) ? (
        <Box gap={1} testID="reminder-weekdays">
          <Text variant="heading">{t('reminders:form.days')}</Text>
          {WEEKDAYS.map((day) => (
            <Checkbox
              key={day}
              testID={`reminder-weekday-${day}`}
              label={t(`reminders:weekdays.${day}`)}
              checked={draft.weekdays.includes(day)}
              disabled={busy}
              onCheckedChange={(on) => {
                setDraft((previous) => toggleWeekday(previous, day, on));
              }}
            />
          ))}
          {errors?.weekdays === undefined ? null : (
            <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
              {t('reminders:validation.noDays')}
            </Text>
          )}
        </Box>
      ) : null}
      {reminder === null ? null : (
        <Checkbox
          testID="reminder-enabled"
          label={t('reminders:form.enabled')}
          checked={draft.enabled}
          disabled={busy}
          onCheckedChange={(enabled) => {
            setDraft((previous) => ({ ...previous, enabled }));
          }}
        />
      )}
      <Button
        testID="reminder-save"
        label={t('reminders:form.save')}
        loading={saving.isPending}
        disabled={removing.isPending}
        onPress={() => {
          setTried(true);
          if (parsed.ok) {
            void write(() => saving.save(parsed.input));
          }
        }}
      />
      {reminder === null ? null : (
        <Button
          testID="reminder-remove"
          variant="danger"
          label={t('reminders:form.remove')}
          loading={removing.isPending}
          disabled={saving.isPending}
          onPress={() => {
            void write(() => removing.remove(reminder.id));
          }}
        />
      )}
    </Screen>
  );
}

/**
 * Crear un recordatorio, o cambiar y borrar el de la ruta (`/client/reminders/<id>`) (T8.10, ADR 0079). Los días se cruzan con los del plan
 * al programarlo, así que elegir de más no hace que suene en balde. Necesita conexión: si falla, avisa y conserva lo escrito.
 */
export function ReminderFormScreen() {
  const { t } = useTranslation(['reminders']);
  const id = routeParam(useLocalSearchParams<{ id?: string }>().id);
  const reminders = useReminders();
  useRefreshErrorToast(reminders);
  // El de cuando se abrió: si se borra desde aquí, la pantalla no cambia a «ya no existe» mientras se cierra.
  const found = reminders.data?.find((reminder) => reminder.id === id);
  const [opened, setOpened] = useState(found);
  if (opened === undefined && found !== undefined) {
    setOpened(found);
  }

  if (id === '') {
    return (
      <>
        <StackHeader title={t('reminders:form.newTitle')} />
        <ReminderForm reminder={null} />
      </>
    );
  }
  return (
    <>
      <StackHeader title={t('reminders:form.editTitle')} />
      {opened !== undefined ? (
        <ReminderForm reminder={opened} />
      ) : (
        <Screen>
          {reminders.data === undefined ? (
            <QueryStatus
              query={reminders}
              loadingMessage={t('reminders:loading')}
              retryLabel={t('reminders:retry')}
            />
          ) : (
            <Text testID="reminder-gone">{t('reminders:form.gone')}</Text>
          )}
        </Screen>
      )}
    </>
  );
}
