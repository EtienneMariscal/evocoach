import { useEffect } from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useTranslation } from '@/core/i18n';
import { Box, Button, Text } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import { toastDuration, type Toast } from '../domain/toast';
import { useToastStore } from '../hooks/toast-store';
import { useScreenReaderEnabled } from '../hooks/use-screen-reader-enabled';

const useStyles = createStyles((theme) => ({
  host: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: theme.space[4] },
  card: {
    width: '100%',
    maxWidth: theme.size.maxContentWidth,
    alignSelf: 'center',
    marginTop: theme.space[2],
    // Con una sombra tan suave, un aviso que flota sobre tarjetas blancas necesita un borde que se vea, no la línea fina.
    borderColor: theme.color.border.default,
    borderLeftWidth: theme.borderWidth.strong,
    borderLeftColor: theme.color.feedback.danger,
  },
}));

function ToastCard({ toast, onDismiss }: { toast: Toast; onDismiss: () => void }) {
  const { t } = useTranslation(['feedback', 'errors']);
  const styles = useStyles();
  const { onRetry } = toast;

  return (
    <Box
      testID="toast"
      background="raised"
      radius="md"
      elevation={2}
      bordered
      padding={4}
      gap={2}
      style={styles.card}
    >
      <Text>{t(toast.messageKey)}</Text>
      <Box row wrap justify="flex-end" gap={2}>
        {onRetry === undefined ? null : (
          <Button
            variant="secondary"
            label={t('feedback:toast.retry')}
            onPress={() => {
              onDismiss();
              onRetry();
            }}
          />
        )}
        <Button variant="ghost" label={t('feedback:toast.dismiss')} onPress={onDismiss} />
      </Box>
    </Box>
  );
}

/**
 * Donde salen los avisos de errores recuperables (plan §3.6: «toasts para errores recuperables»): encima de todo, bajo la
 * barra de estado, sin quitar la pantalla de en medio. Se monta UNA vez en la raíz de la app (dentro del tema).
 *
 * El contenedor es una región viva que existe siempre (vacía): el lector de pantalla anuncia el texto cuando aparece. Un aviso
 * sin acción desaparece solo a los 8 s; uno con «Reintentar», o con un lector de pantalla activo, se queda hasta que se cierra.
 * No depende del color: es un texto.
 */
export function ToastHost() {
  const styles = useStyles();
  const toast = useToastStore((state) => state.toast);
  const dismiss = useToastStore((state) => state.dismiss);
  const screenReader = useScreenReaderEnabled();

  useEffect(() => {
    // Con lector de pantalla la persona necesita el tiempo que haga falta para llegar al aviso (WCAG 2.2.1): no se autocierra.
    if (toast === null || screenReader) {
      return undefined;
    }
    const duration = toastDuration(toast);
    if (duration === null) {
      return undefined;
    }
    const timer = setTimeout(() => {
      dismiss(toast.id);
    }, duration);
    return () => {
      clearTimeout(timer);
    };
  }, [toast, dismiss, screenReader]);

  return (
    <SafeAreaView edges={['top']} pointerEvents="box-none" style={styles.host}>
      <View accessibilityLiveRegion="polite" pointerEvents="box-none">
        {toast === null ? null : (
          <ToastCard
            key={toast.id}
            toast={toast}
            onDismiss={() => {
              dismiss(toast.id);
            }}
          />
        )}
      </View>
    </SafeAreaView>
  );
}
