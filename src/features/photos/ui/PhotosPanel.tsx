import { useRouter } from 'expo-router';
import { ScrollView } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { Button, Card, Text } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

const useStyles = createStyles((theme) => ({
  content: { padding: theme.density.client.margin, gap: theme.density.client.cardGap },
}));

/**
 * La sección «Fotos» de Progreso (T7.1, ADR 0058): por ahora, el acceso a hacer o elegir una foto y dejarla lista. La galería, el
 * borrado y el comparador son T7.4; guardarla en la cuenta, T7.2. Va dentro de un `ScrollView` propio porque «Progreso» no
 * desplaza por su cuenta (sus otras secciones son listas virtualizadas).
 */
export function PhotosPanel() {
  const { t } = useTranslation(['photos']);
  const router = useRouter();
  const styles = useStyles();
  return (
    <ScrollView contentContainerStyle={styles.content} testID="photos-panel">
      <Card>
        <Text variant="heading">{t('photos:panel.title')}</Text>
        <Text tone="secondary">{t('photos:panel.description')}</Text>
      </Card>
      <Button
        testID="photos-add"
        label={t('photos:panel.add')}
        accessibilityHint={t('photos:panel.addHint')}
        onPress={() => {
          router.push('/client/photos/new');
        }}
        fullWidth
      />
    </ScrollView>
  );
}
