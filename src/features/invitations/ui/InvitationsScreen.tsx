import { Stack } from 'expo-router';
import { useMemo } from 'react';
import { ActivityIndicator, Alert } from 'react-native';

import { mapSupabaseError, type AppErrorCode } from '@/core/errors';
import { useTranslation } from '@/core/i18n';
import { isWaitingForNetwork } from '@/core/query';
import { formatLongDate } from '@/core/utils/format-date';
import { useToast } from '@/features/feedback';
import { Box, Button, Card, ListItem, Screen, Text } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';

import {
  formatInvitationCode,
  invitationState,
  spellInvitationCode,
  splitInvitations,
  type Invitation,
  type InvitationState,
} from '../domain/invitation';
import { useCreateInvitation, useInvitations, useRevokeInvitation } from '../hooks/use-invitations';
import { useShareInvitation } from '../hooks/use-share-invitation';

type ActiveCardProps = {
  invitation: Invitation;
  /** Esta invitación se está revocando. */
  revoking: boolean;
  /** Otra se está revocando: hasta que acabe no se pide otra revocación (un segundo `mutate` taparía el aviso del primero). */
  revokeBlocked: boolean;
  onShare: (invitation: Invitation) => void;
  onRevoke: (invitation: Invitation) => void;
};

/** Una invitación activa: su código bien grande, hasta cuándo vale y las dos acciones (compartir y revocar). */
function ActiveInvitationCard({
  invitation,
  revoking,
  revokeBlocked,
  onShare,
  onRevoke,
}: ActiveCardProps) {
  const { t } = useTranslation(['invitations']);
  const spelled = spellInvitationCode(invitation.code);

  return (
    <Card density="pro">
      <Text variant="label" tone="secondary">
        {t('invitations:codeLabel')}
      </Text>
      {/* El lector de pantalla deletrea el código en vez de leerlo como una palabra. */}
      <Text
        variant="title"
        selectable
        testID="invitation-code"
        accessibilityLabel={`${t('invitations:codeLabel')}: ${spelled}`}
      >
        {formatInvitationCode(invitation.code)}
      </Text>
      <Text tone="secondary">
        {t('invitations:active.expires', { date: formatLongDate(invitation.expiresAt) })}
      </Text>
      <Box row wrap gap={2}>
        <Button
          label={t('invitations:share.action')}
          accessibilityLabel={t('invitations:share.actionFor', { code: spelled })}
          onPress={() => {
            onShare(invitation);
          }}
        />
        <Button
          variant="secondary"
          label={t('invitations:revoke.action')}
          accessibilityLabel={t('invitations:revoke.actionFor', { code: spelled })}
          loading={revoking}
          disabled={revokeBlocked}
          onPress={() => {
            onRevoke(invitation);
          }}
        />
      </Box>
    </Card>
  );
}

/** El texto del estado de una invitación que ya no está activa. El estado va SIEMPRE en palabras, no solo en color. */
function usePreviousStateText() {
  const { t } = useTranslation(['invitations']);
  return (invitation: Invitation, state: InvitationState): string => {
    switch (state) {
      case 'redeemed':
        return t('invitations:state.redeemed', {
          date: formatLongDate(invitation.redeemedAt ?? invitation.createdAt),
        });
      case 'revoked':
        return t('invitations:state.revoked');
      default:
        return t('invitations:state.expired', { date: formatLongDate(invitation.expiresAt) });
    }
  };
}

function LoadFailed({ code, onRetry }: { code: AppErrorCode; onRetry: () => void }) {
  const { t } = useTranslation(['invitations', 'errors']);
  return (
    <Box gap={3}>
      <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
        {t(`errors:${code}`)}
      </Text>
      <Button variant="secondary" label={t('invitations:retry')} onPress={onRetry} />
    </Box>
  );
}

/**
 * Invitaciones del profesional (T3.1): crear una, compartir su código y ver cuáles siguen activas y qué pasó con las demás.
 * El cliente escribe el código al crear su cuenta (ADR 0016). Crear y revocar son RPC; los errores se avisan con el texto de su
 * código (`errors:<código>`), con «Reintentar» si es pasajero. La lista se vuelve a leer tras cada cambio.
 */
export function InvitationsScreen() {
  const { t } = useTranslation(['invitations']);
  const theme = useTheme();
  const { showError } = useToast();
  const invitations = useInvitations();
  const create = useCreateInvitation();
  const revoke = useRevokeInvitation();
  const share = useShareInvitation();
  const previousStateText = usePreviousStateText();

  const sections = useMemo(
    () => (invitations.data === undefined ? null : splitInvitations(invitations.data, new Date())),
    [invitations.data],
  );

  const createInvitation = () => {
    create.mutate(undefined, {
      onError: (error) => {
        showError(error, { onRetry: createInvitation });
      },
    });
  };

  const confirmRevoke = (invitation: Invitation) => {
    Alert.alert(
      t('invitations:revoke.confirmTitle'),
      t('invitations:revoke.confirmMessage', { code: formatInvitationCode(invitation.code) }),
      [
        { text: t('invitations:revoke.cancel'), style: 'cancel' },
        {
          text: t('invitations:revoke.confirm'),
          style: 'destructive',
          onPress: () => {
            revoke.mutate(invitation.id, {
              onError: (error) => {
                showError(error);
              },
            });
          },
        },
      ],
    );
  };

  const retryLoad = () => {
    void invitations.refetch();
  };

  return (
    <Screen density="pro">
      <Stack.Screen
        options={{
          headerShown: true,
          title: t('invitations:title'),
          headerStyle: { backgroundColor: theme.color.bg.surface },
          headerTintColor: theme.color.text.primary,
          headerTitleStyle: { ...theme.typography.heading, color: theme.color.text.primary },
          contentStyle: { backgroundColor: theme.color.bg.canvas },
        }}
      />
      <Text tone="secondary">{t('invitations:intro')}</Text>
      <Button
        label={t('invitations:create')}
        onPress={createInvitation}
        loading={create.isPending}
        fullWidth
      />

      {sections === null ? (
        invitations.isError ? (
          <LoadFailed code={mapSupabaseError(invitations.error).code} onRetry={retryLoad} />
        ) : isWaitingForNetwork(invitations) ? (
          <LoadFailed code="network" onRetry={retryLoad} />
        ) : (
          <Box row align="center" gap={3}>
            <ActivityIndicator color={theme.color.brand.primary} />
            <Text tone="secondary" accessibilityLiveRegion="polite">
              {t('invitations:loading')}
            </Text>
          </Box>
        )
      ) : sections.active.length === 0 && sections.previous.length === 0 ? (
        <Text tone="secondary">{t('invitations:empty')}</Text>
      ) : (
        <>
          <Text variant="heading" accessibilityRole="header">
            {t('invitations:active.title')}
          </Text>
          {sections.active.length === 0 ? (
            <Text tone="secondary">{t('invitations:active.none')}</Text>
          ) : (
            sections.active.map((invitation) => (
              <ActiveInvitationCard
                key={invitation.id}
                invitation={invitation}
                revoking={revoke.isPending && revoke.variables === invitation.id}
                revokeBlocked={revoke.isPending && revoke.variables !== invitation.id}
                onShare={share}
                onRevoke={confirmRevoke}
              />
            ))
          )}

          {sections.previous.length === 0 ? null : (
            <>
              <Text variant="heading" accessibilityRole="header">
                {t('invitations:previous.title')}
              </Text>
              <Card density="pro">
                {sections.previous.map((invitation) => (
                  <ListItem
                    key={invitation.id}
                    title={formatInvitationCode(invitation.code)}
                    subtitle={previousStateText(
                      invitation,
                      invitationState(invitation, new Date()),
                    )}
                  />
                ))}
              </Card>
            </>
          )}
        </>
      )}
    </Screen>
  );
}
