import { useRouter } from 'expo-router';

import { mapSupabaseError } from '@/core/errors';
import { useTranslation } from '@/core/i18n';
import { InvitationCodeStep } from '@/features/onboarding';

import { useRedeemInvitation } from '../hooks/use-my-professional';

/**
 * El canje de un código de quien ya tiene cuenta de cliente y no tiene profesional (T3.3, ADR 0027): lo que el alta hace al
 * terminar (ADR 0016), pero sin alta de por medio. Pide el código y enseña quién invita (el mismo paso del alta); al confirmar
 * llama a `redeem_invitation`, y con el vínculo creado vuelve a «Hoy», donde ya sale su profesional. Si el canje falla (caducó
 * entre medias…) el texto del código de error sale bajo la tarjeta y se puede elegir otro código; si ya había un vínculo
 * (`already_linked`, creado desde otro dispositivo) vuelve a «Hoy» igual que tras un canje bueno.
 */
export function RedeemInvitationScreen() {
  const { t } = useTranslation(['links']);
  const router = useRouter();
  const redeem = useRedeemInvitation();

  const backToToday = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/');
    }
  };

  return (
    <InvitationCodeStep
      description={t('links:redeem.description')}
      confirmLabel={t('links:redeem.confirm')}
      confirming={redeem.isPending}
      confirmError={redeem.isError ? mapSupabaseError(redeem.error).code : null}
      onConfirm={(found) => {
        redeem.mutate(found.code, {
          onSuccess: backToToday,
          // El vínculo ya existe (creado desde otro dispositivo): «Hoy», ya al día, enseña a su profesional; otro código no hace falta.
          onError: (error) => {
            if (mapSupabaseError(error).code === 'already_linked') {
              backToToday();
            }
          },
        });
      }}
      onAnother={() => {
        redeem.reset();
      }}
    />
  );
}
