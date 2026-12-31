import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Alert } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { useSessionUser } from '@/features/auth';
import { useToast } from '@/features/feedback';

import { linksRepository } from '../data/links-repository';
import type { MyProfessional } from '../domain/link';
import { myProfessionalKey, useRefreshLinks } from './use-my-professional';

/** Quién termina el vínculo y con quién: cada parte lee un aviso distinto antes de confirmar. */
export type EndLinkRequest =
  | { readonly side: 'client'; readonly linkId: string; readonly professionalName: string }
  | { readonly side: 'professional'; readonly linkId: string; readonly clientName: string };

/**
 * Termina un vínculo (T3.5). Se vuelve a leer lo del vínculo también si falla (puede que ya estuviera terminado desde el otro
 * lado). `alsoRefresh` es lo que quien llama necesita al día además (la lista de clientes del profesional): se espera igual
 * que el resto, así la mutación sigue «en curso» hasta que todo está al día. Los fallos son `AppError`: los muestra quien llama.
 */
export function useEndLink(alsoRefresh?: () => unknown) {
  const userId = useSessionUser()?.id;
  const queryClient = useQueryClient();
  const refresh = useRefreshLinks();
  return useMutation({
    mutationFn: (linkId: string) => linksRepository.endLink(linkId),
    // El servidor ya confirmó que terminó: «Tu profesional» no espera a la relectura para dejar de enseñarlo. Si esa lectura
    // falla (red inestable), la tarjeta se quedaría con un profesional que ya no lo es y sin ningún aviso.
    onSuccess: (_data, linkId) => {
      if (userId !== undefined) {
        queryClient.setQueryData<MyProfessional | null>(myProfessionalKey(userId), (current) =>
          current?.linkId === linkId ? null : current,
        );
      }
    },
    onSettled: async () => {
      await Promise.all([refresh(), alsoRefresh?.()]);
    },
  });
}

/**
 * El flujo de terminar un vínculo, igual para las dos partes (T3.5, ADR 0028): `confirm` abre la confirmación (nativa, como la de
 * revocar una invitación) con lo que va a pasar y, al confirmar, llama a `end_link`. Un fallo se avisa con el texto de su código
 * (con «Reintentar» si es pasajero: repite el envío sin volver a preguntar).
 *
 * Solo hay un envío a la vez: mientras `pendingLinkId` no sea `null`, quien pinta los botones debe tener el resto desactivados
 * (un segundo `mutate` taparía el aviso del primero).
 */
export function useEndLinkFlow(alsoRefresh?: () => unknown) {
  const { t } = useTranslation(['links']);
  const { showError } = useToast();
  const endLink = useEndLink(alsoRefresh);

  const run = (linkId: string) => {
    endLink.mutate(linkId, {
      onError: (error) => {
        showError(error, {
          onRetry: () => {
            run(linkId);
          },
        });
      },
    });
  };

  const confirm = (request: EndLinkRequest) => {
    const texts =
      request.side === 'client'
        ? {
            title: t('links:unlink.client.confirmTitle'),
            message: t('links:unlink.client.confirmMessage', { name: request.professionalName }),
            confirm: t('links:unlink.client.confirm'),
          }
        : {
            title: t('links:unlink.professional.confirmTitle', { name: request.clientName }),
            message: t('links:unlink.professional.confirmMessage'),
            confirm: t('links:unlink.professional.confirm'),
          };
    Alert.alert(texts.title, texts.message, [
      { text: t('links:unlink.cancel'), style: 'cancel' },
      {
        text: texts.confirm,
        style: 'destructive',
        onPress: () => {
          run(request.linkId);
        },
      },
    ]);
  };

  return {
    confirm,
    /** El vínculo que se está terminando ahora, o `null`. */
    pendingLinkId: endLink.isPending ? endLink.variables : null,
    /** El último envío terminó el vínculo y todo está al día. */
    ended: endLink.isSuccess,
  };
}
