import { zodResolver } from '@hookform/resolvers/zod';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { routeParam } from '@/core/utils/route-param';
import { QueryStatus, useRefreshErrorToast, useToast } from '@/features/feedback';
import { Button, Card, Screen, StackHeader, Text } from '@/ui/primitives';

import type { CheckinQuestion } from '../domain/question';
import {
  EMPTY_QUESTION_FORM,
  questionFormSchema,
  questionToFormValues,
  toQuestionInput,
  type QuestionFormValues,
} from '../domain/question-form';
import { useAddQuestion, useCheckinTemplate, useReplaceQuestion } from '../hooks/use-checkins';
import { QuestionFields } from './QuestionFields';

type FormProps = {
  templateId: string;
  /** La pregunta que se edita; sin ella se añade una nueva al final. */
  questionId: string | undefined;
  initial: QuestionFormValues;
};

/**
 * El formulario de una pregunta. Guardar espera al servidor: una pregunta nueva se añade al final y una editada se SUSTITUYE (la
 * vigente se archiva y se crea otra en su posición, en una transacción: las respuestas ya dadas son de la anterior). Si falla,
 * el formulario se queda como está y sale un aviso con «Reintentar».
 */
function QuestionForm({ templateId, questionId, initial }: FormProps) {
  const { t } = useTranslation(['checkins']);
  const router = useRouter();
  const { showError } = useToast();
  const add = useAddQuestion(templateId);
  const replace = useReplaceQuestion();
  const { control, handleSubmit } = useForm<QuestionFormValues>({
    resolver: zodResolver(questionFormSchema),
    defaultValues: initial,
  });
  const type = useWatch({ control, name: 'type' });
  const editing = questionId !== undefined;

  const submit = handleSubmit(async (values) => {
    const input = toQuestionInput(values);
    if (input === null) {
      return;
    }
    try {
      if (questionId === undefined) {
        await add.mutateAsync(input);
      } else {
        await replace.mutateAsync({ ...input, questionId });
      }
      router.back();
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void submit();
        },
      });
    }
  });

  return (
    <>
      {editing ? (
        <Text tone="secondary" testID="question-edit-hint">
          {t('checkins:question.editHint')}
        </Text>
      ) : null}
      <QuestionFields control={control} type={type} />
      <Button
        testID="question-save"
        label={editing ? t('checkins:question.save.edit') : t('checkins:question.save.add')}
        onPress={() => void submit()}
        loading={add.isPending || replace.isPending}
        fullWidth
      />
    </>
  );
}

/**
 * Añadir una pregunta a un cuestionario o editar una (T7.6, ADR 0063): `id` es el del cuestionario y `questionId`, si viene, el de
 * la pregunta. La pregunta que se edita se conserva al abrir: al guardar, el cuestionario se relee y la antigua ya no está (la
 * sustituye otra), y el formulario no debe cambiar por debajo ni enseñar «ya no está» antes de volver atrás. Si al abrir ya no
 * existe (otro dispositivo la editó o la quitó), lo dice.
 */
export function QuestionFormScreen() {
  const { t } = useTranslation(['checkins']);
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string; questionId?: string }>();
  const templateId = routeParam(params.id);
  const rawQuestionId = routeParam(params.questionId);
  const questionId = rawQuestionId === '' ? undefined : rawQuestionId;
  const query = useCheckinTemplate(templateId);
  useRefreshErrorToast(query);
  const found =
    questionId === undefined
      ? undefined
      : query.data?.questions.find((candidate) => candidate.id === questionId);
  const [kept, setKept] = useState<CheckinQuestion | undefined>(undefined);
  // Ajustar el estado al renderizar (no en un efecto): la primera vez que la pregunta aparece, se guarda.
  if (found !== undefined && kept === undefined) {
    setKept(found);
  }
  const question = kept ?? found;

  let body;
  if (query.data === undefined) {
    body = (
      <QueryStatus
        query={query}
        loadingMessage={t('checkins:question.loading')}
        retryLabel={t('checkins:question.retry')}
      />
    );
  } else if (query.data === null) {
    body = (
      <Card density="pro" testID="question-template-not-found">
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
  } else if (questionId !== undefined && question === undefined) {
    body = (
      <Card density="pro" testID="question-not-found">
        <Text variant="heading">{t('checkins:question.notFound.title')}</Text>
        <Text tone="secondary">{t('checkins:question.notFound.description')}</Text>
        <Button
          variant="secondary"
          label={t('checkins:question.notFound.back')}
          onPress={() => {
            router.back();
          }}
        />
      </Card>
    );
  } else {
    body = (
      <QuestionForm
        templateId={templateId}
        questionId={questionId}
        initial={question === undefined ? EMPTY_QUESTION_FORM : questionToFormValues(question)}
      />
    );
  }

  return (
    <>
      <StackHeader
        title={
          questionId === undefined
            ? t('checkins:question.newTitle')
            : t('checkins:question.editTitle')
        }
      />
      <Screen density="pro">{body}</Screen>
    </>
  );
}
