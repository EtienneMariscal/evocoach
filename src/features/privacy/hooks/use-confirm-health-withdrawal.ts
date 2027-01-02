import { Alert } from 'react-native';

import { useTranslation } from '@/core/i18n';

/** Retirar los datos de salud termina el vínculo y eso no se deshace: se dice antes lo que va a pasar. */
export function useConfirmHealthWithdrawal() {
  const { t } = useTranslation(['privacy']);
  return (onConfirm: () => void): void => {
    Alert.alert(t('privacy:confirm.title'), t('privacy:confirm.message'), [
      { text: t('privacy:confirm.cancel'), style: 'cancel' },
      { text: t('privacy:confirm.confirm'), style: 'destructive', onPress: onConfirm },
    ]);
  };
}
