import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Alert } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { routeParam } from '@/core/utils/route-param';
import { QueryStatus, useToast } from '@/features/feedback';
import { Box, Button, Card, Screen, StackHeader, Text } from '@/ui/primitives';

import {
  moveQuestionId,
  sortQuestions,
  type CheckinQuestion,
  type CheckinTemplate,
  type MoveDirection,
} from '../domain/question';
import {
  useArchiveCheckinTemplate,
  useArchiveQuestion,
  useCheckinTemplate,
  useReorderQuestions,
} from '../hooks/use-checkins';
import { useRefreshFailureToast } from '../hooks/use-refresh-failure-toast';
import { QuestionRow } from './QuestionRow';
import { TemplateNameCard } from './TemplateNameCard';

type BuilderProps = {
  template: CheckinTemplate;
};

/** El constructor de un cuestionario que existe: su nombre, sus preguntas (editar, ordenar, quitar, añadir) y archivarlo. */
function TemplateBuilder({ template }: BuilderProps) {
  const { t } = useTranslation(['checkins']);
  const router = useRouter();
  const { showError } = useToast();
  const reorder = useReorderQuestions(template.id);
  const remove = useArchiveQuestion();
  const archive = useArchiveCheckinTemplate(template.id);
  const questions = useMemo(() => sortQuestions(template.questions), [template.questions]);
  const ids = useMemo(() => questions.map((question) => question.id), [questions]);
  const busy = reorder.isPending || remove.isPending || archive.isPending;

  const move = (question: CheckinQuestion, direction: MoveDirection) => {
    const next = moveQuestionId(ids, question.id, direction);
    if (next === null) {
      return;
    }
    // La mutación no termina hasta releer el cuestionario: un fallo (`conflict`, la lista ya no es la de la plantilla) sale como
    // aviso y la pantalla ya muestra lo que hay ahora.
    reorder.mutate(next, {
      onError: (error) => {
        showError(error, {
          onRetry: () => {
            move(question, direction);
          },
        });
      },
    });
  };

  const removeQuestion = async (question: CheckinQuestion) => {
    try {
      await remove.mutateAsync(question.id);
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void removeQuestion(question);
        },
      });
    }
  };

  const confirmRemove = (question: CheckinQuestion) => {
    Alert.alert(t('checkins:builder.remove.title'), t('checkins:builder.remove.message'), [
      { text: t('checkins:builder.remove.cancel'), style: 'cancel' },
      {
        text: t('checkins:builder.remove.confirm'),
        style: 'destructive',
        onPress: () => {
          void removeQuestion(question);
        },
      },
    ]);
  };

  const archiveTemplate = async () => {
    try {
      await archive.mutateAsync();
      router.back();
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void archiveTemplate();
        },
      });
    }
  };

  const confirmArchive = () => {
    Alert.alert(
      t('checkins:builder.archive.confirmTitle'),
      t('checkins:builder.archive.confirmMessage'),
      [
        { text: t('checkins:builder.archive.cancel'), style: 'cancel' },
        {
          text: t('checkins:builder.archive.confirm'),
          style: 'destructive',
          onPress: () => {
            void archiveTemplate();
          },
        },
      ],
    );
  };

  return (
    <Box gap={4} testID="checkin-template-builder">
      <TemplateNameCard template={template} />
      <Text tone="secondary">{t('checkins:builder.intro')}</Text>
      <Box gap={3}>
        <Text variant="heading" accessibilityRole="header">
          {t('checkins:builder.questions.title')}
        </Text>
        {questions.length === 0 ? (
          <Text tone="secondary" testID="checkin-questions-empty">
            {t('checkins:builder.questions.empty')}
          </Text>
        ) : (
          <>
            <Text tone="secondary" accessibilityLiveRegion="polite">
              {t('checkins:builder.questions.count', { count: questions.length })}
            </Text>
            {questions.map((question, index) => (
              <QuestionRow
                key={question.id}
                question={question}
                index={index}
                total={questions.length}
                busy={busy}
                onEdit={() => {
                  router.push({
                    pathname: '/professional/checkin-template/[id]/question',
                    params: { id: template.id, questionId: question.id },
                  });
                }}
                onMove={(direction) => {
                  move(question, direction);
                }}
                onRemove={() => {
                  confirmRemove(question);
                }}
              />
            ))}
          </>
        )}
        <Button
          testID="checkin-question-add"
          label={t('checkins:builder.questions.add')}
          disabled={busy}
          onPress={() => {
            router.push({
              pathname: '/professional/checkin-template/[id]/question',
              params: { id: template.id },
            });
          }}
          fullWidth
        />
      </Box>
      <Button
        testID="checkin-template-archive"
        variant="secondary"
        label={t('checkins:builder.archive.button')}
        loading={archive.isPending}
        disabled={busy}
        onPress={confirmArchive}
        fullWidth
      />
    </Box>
  );
}

/**
 * El constructor de un cuestionario de check-in (T7.6, ADR 0063), por el `id` de la ruta: nombre, preguntas con su tipo y si son
 * obligatorias, y el orden. Sin datos, la carga o el fallo con «Reintentar»; un cuestionario que ya no está (archivado desde otro
 * dispositivo, o ajeno: la base no distingue) lo dice con la salida al listado.
 */
export function CheckinTemplateScreen() {
  const { t } = useTranslation(['checkins']);
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string }>();
  const templateId = routeParam(params.id);
  const query = useCheckinTemplate(templateId);
  useRefreshFailureToast(query);
  const template = query.data;

  let body;
  if (template === undefined) {
    body = (
      <QueryStatus
        query={query}
        loadingMessage={t('checkins:builder.loading')}
        retryLabel={t('checkins:builder.retry')}
      />
    );
  } else if (template === null) {
    body = (
      <Card density="pro" testID="checkin-template-not-found">
        <Text variant="heading">{t('checkins:builder.notFound.title')}</Text>
        <Text tone="secondary">{t('checkins:builder.notFound.description')}</Text>
        <Button
          variant="secondary"
          label={t('checkins:builder.notFound.back')}
          onPress={() => {
            router.back();
          }}
        />
      </Card>
    );
  } else {
    body = <TemplateBuilder template={template} />;
  }

  return (
    <>
      <StackHeader title={template ? template.name : t('checkins:builder.title')} />
      <Screen density="pro">{body}</Screen>
    </>
  );
}
