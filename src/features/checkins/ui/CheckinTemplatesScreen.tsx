import { useRouter } from 'expo-router';
import { Fragment, useMemo, type ReactNode } from 'react';
import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { QueryStatus } from '@/features/feedback';
import { Box, Button, ListItem, Screen, Text } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import { sortTemplates } from '../domain/question';
import { useCheckinTemplates } from '../hooks/use-checkins';
import { useRefreshFailureToast } from '../hooks/use-refresh-failure-toast';

const useStyles = createStyles((theme) => ({
  list: { overflow: 'hidden' },
  separator: { height: theme.borderWidth.default, backgroundColor: theme.color.border.subtle },
}));

type Props = {
  /** El selector de sección de la Biblioteca. */
  switcher: ReactNode;
};

/**
 * La sección «Cuestionarios» de la Biblioteca (T7.6, ADR 0063): los cuestionarios de check-in del profesional, por nombre, con
 * cuántas preguntas vigentes tiene cada uno. «Nuevo cuestionario» abre el alta y cada fila, su constructor. Los archivados no salen.
 * No se virtualiza: el repositorio trae como mucho 200.
 */
export function CheckinTemplatesScreen({ switcher }: Props) {
  const { t } = useTranslation(['checkins']);
  const router = useRouter();
  const styles = useStyles();
  const templates = useCheckinTemplates();
  useRefreshFailureToast(templates);
  const sorted = useMemo(
    () => (templates.data === undefined ? [] : sortTemplates(templates.data)),
    [templates.data],
  );

  let content: ReactNode;
  if (templates.data === undefined) {
    content = (
      <QueryStatus
        query={templates}
        loadingMessage={t('checkins:templates.loading')}
        retryLabel={t('checkins:templates.retry')}
      />
    );
  } else if (sorted.length === 0) {
    content = (
      <Text tone="secondary" testID="checkin-templates-empty">
        {t('checkins:templates.empty')}
      </Text>
    );
  } else {
    content = (
      <>
        <Text tone="secondary" accessibilityLiveRegion="polite">
          {t('checkins:templates.count', { count: sorted.length })}
        </Text>
        <Box bordered radius="lg" background="surface" style={styles.list}>
          {sorted.map((template, index) => (
            <Fragment key={template.id}>
              {index === 0 ? null : <View style={styles.separator} />}
              <ListItem
                testID={`checkin-template-${template.id}`}
                title={template.name}
                subtitle={t('checkins:templates.row.questions', { count: template.questionCount })}
                accessibilityHint={t('checkins:templates.row.openHint')}
                onPress={() => {
                  router.push(`/professional/checkin-template/${template.id}`);
                }}
              />
            </Fragment>
          ))}
        </Box>
      </>
    );
  }

  return (
    <Screen density="pro">
      {switcher}
      <Text tone="secondary">{t('checkins:templates.intro')}</Text>
      <Button
        testID="checkin-templates-new"
        label={t('checkins:templates.new')}
        onPress={() => {
          router.push('/professional/checkin-template/new');
        }}
        fullWidth
      />
      <Box gap={3} testID="checkin-templates-panel">
        {content}
      </Box>
    </Screen>
  );
}
