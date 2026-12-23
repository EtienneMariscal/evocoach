import { useEffect, useRef, useState } from 'react';

import { useTranslation } from '@/core/i18n';
import { queryFailureCode } from '@/core/query';
import { useToast } from '@/features/feedback';
import { Box, Button, Card, Checkbox, Input, Text } from '@/ui/primitives';
import type { Density } from '@/ui/theme';

import {
  isPreferencesChange,
  parseDraft,
  preferenceKinds,
  toDraft,
  toggleKind,
  type NotificationPreferences,
  type NotificationRole,
  type PreferenceKind,
  type PreferencesDraft,
  type QuietHoursError,
} from '../domain/notification-preferences';
import {
  useNotificationPreferences,
  useSaveNotificationPreferences,
} from '../hooks/use-notification-preferences';

/**
 * Qué avisos recibe la cuenta y a qué horas no (T8.9, ADR 0078), en los ajustes de las dos zonas. Son de la CUENTA y valen para todos sus
 * dispositivos; el permiso de este móvil es la otra tarjeta (`NotificationsCard`). Las aplica el servidor al enviar. Se guarda con el botón,
 * todo de una vez, y solo si hay un cambio válido.
 */
export function NotificationPreferencesCard({
  density,
  role,
}: {
  density: Density;
  role: NotificationRole;
}) {
  const { t } = useTranslation(['notifications', 'errors']);
  const preferences = useNotificationPreferences(role);
  const failure = queryFailureCode(preferences);

  return (
    <Card density={density} testID="notification-preferences">
      <Text variant="heading" accessibilityRole="header">
        {t('notifications:preferences.title')}
      </Text>
      <Text tone="secondary">{t('notifications:preferences.description')}</Text>
      {failure !== null ? (
        <Box gap={3}>
          <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
            {t(`errors:${failure}`)}
          </Text>
          <Button
            testID="notification-preferences-retry"
            variant="secondary"
            label={t('notifications:preferences.retry')}
            onPress={() => {
              void preferences.refetch();
            }}
          />
        </Box>
      ) : preferences.data === undefined ? (
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {t('notifications:preferences.loading')}
        </Text>
      ) : (
        <PreferencesForm role={role} saved={preferences.data} />
      )}
    </Card>
  );
}

function PreferencesForm({
  role,
  saved,
}: {
  role: NotificationRole;
  saved: NotificationPreferences;
}) {
  const { t } = useTranslation(['notifications']);
  const { save, isPending } = useSaveNotificationPreferences(role);
  const { showError } = useToast();
  // Lo elegido, o `null` si no se ha tocado nada (entonces se ve lo guardado).
  const [edited, setEdited] = useState<PreferencesDraft | null>(null);
  const [justSaved, setJustSaved] = useState(false);
  // Un envío a la vez: `isPending` llega con el siguiente dibujo y dos pulsaciones seguidas cabrían antes.
  const sending = useRef(false);

  const draft = edited ?? toDraft(saved);
  const parsed = parseDraft(draft);

  // Lo que enseña la tarjeta AHORA: «Reintentar» del aviso puede llegar con otra cosa ya elegida, y manda esa.
  const shown = useRef(draft);
  useEffect(() => {
    shown.current = draft;
  });

  const edit = (next: PreferencesDraft): void => {
    setEdited(next);
    setJustSaved(false);
  };

  const submit = async (): Promise<void> => {
    const input = parseDraft(shown.current);
    if (!input.ok || sending.current) {
      return;
    }
    sending.current = true;
    try {
      const { preferences } = await save(input.preferences);
      // Lo guardado, ya con su forma. No `null`: la caché avisa un instante después y se vería parpadear lo anterior.
      setEdited(toDraft(preferences));
      setJustSaved(true);
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void submit();
        },
      });
    } finally {
      sending.current = false;
    }
  };

  const kindText = (kind: PreferenceKind): { label: string; description: string } => {
    switch (kind) {
      case 'plan_published':
        return {
          label: t('notifications:preferences.kinds.plan_published.label'),
          description: t('notifications:preferences.kinds.plan_published.description'),
        };
      case 'checkin_due':
        return {
          label: t('notifications:preferences.kinds.checkin_due.label'),
          description: t('notifications:preferences.kinds.checkin_due.description'),
        };
      case 'client_inactive':
        return {
          label: t('notifications:preferences.kinds.client_inactive.label'),
          description: t('notifications:preferences.kinds.client_inactive.description'),
        };
    }
  };

  const errorText = (code: QuietHoursError | undefined): string | undefined => {
    switch (code) {
      case undefined:
        return undefined;
      case 'required':
        return t('notifications:preferences.quiet.validation.required');
      case 'invalid':
        return t('notifications:preferences.quiet.validation.invalid');
      case 'same':
        return t('notifications:preferences.quiet.validation.same');
    }
  };

  return (
    <Box gap={3}>
      <Box>
        {preferenceKinds(role).map((kind) => (
          <Checkbox
            key={kind}
            testID={`notification-kind-${kind}`}
            {...kindText(kind)}
            checked={!draft.disabled.includes(kind)}
            disabled={isPending}
            onCheckedChange={(enabled) => {
              edit(toggleKind(draft, kind, enabled));
            }}
          />
        ))}
        <Checkbox
          testID="notification-quiet"
          label={t('notifications:preferences.quiet.label')}
          description={t('notifications:preferences.quiet.description')}
          checked={draft.quietOn}
          disabled={isPending}
          onCheckedChange={(quietOn) => {
            edit({ ...draft, quietOn });
          }}
        />
      </Box>
      {draft.quietOn ? (
        <Box gap={3}>
          <Input
            testID="notification-quiet-start"
            label={t('notifications:preferences.quiet.start')}
            helper={t('notifications:preferences.quiet.helper')}
            value={draft.start}
            onChangeText={(start) => {
              edit({ ...draft, start });
            }}
            disabled={isPending}
            inputMode="numeric"
            maxLength={5}
            error={parsed.ok ? undefined : errorText(parsed.start)}
          />
          <Input
            testID="notification-quiet-end"
            label={t('notifications:preferences.quiet.end')}
            helper={t('notifications:preferences.quiet.helper')}
            value={draft.end}
            onChangeText={(end) => {
              edit({ ...draft, end });
            }}
            disabled={isPending}
            inputMode="numeric"
            maxLength={5}
            error={parsed.ok ? undefined : errorText(parsed.end)}
          />
        </Box>
      ) : null}
      <Button
        testID="notification-preferences-save"
        label={t('notifications:preferences.save')}
        disabled={!isPreferencesChange(draft, saved)}
        loading={isPending}
        onPress={() => {
          void submit();
        }}
      />
      {justSaved ? (
        <Text
          tone="success"
          accessibilityLiveRegion="polite"
          testID="notification-preferences-saved"
        >
          {t('notifications:preferences.saved')}
        </Text>
      ) : null}
    </Box>
  );
}
