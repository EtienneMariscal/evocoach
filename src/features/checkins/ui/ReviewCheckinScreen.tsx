import { zodResolver } from '@hookform/resolvers/zod';
import { useLocalSearchParams } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { formatLocalDay, formatLongDate } from '@/core/utils/format-date';
import { routeParam } from '@/core/utils/route-param';
import { useLogClientAccess } from '@/features/access';
import { QueryStatus, useToast } from '@/features/feedback';
import { Box, Button, Card, Input, Screen, StackHeader, Text } from '@/ui/primitives';

import {
  EMPTY_FEEDBACK_FORM,
  FEEDBACK_MAX_LENGTH,
  feedbackFormSchema,
  isFeedbackErrorCode,
  toFeedback,
  type FeedbackFormValues,
} from '../domain/feedback-form';
import type { CheckinDetail } from '../domain/records';
import { useCheckinRecord, useReviewCheckin } from '../hooks/use-checkin-records';
import { useRefreshFailureToast } from '../hooks/use-refresh-failure-toast';
import { AnswerList } from './AnswerList';

type FormProps = { checkinId: string };

/**
 * El comentario para el cliente y el botón que marca el check-in como revisado (T7.10, ADR 0067). El comentario es opcional:
 * vacío = revisado sin comentario. Enviar espera a que el servidor lo confirme; si falla, el campo conserva lo escrito y el aviso
 * lleva «Reintentar». Si el check-in ya se había revisado desde otro sitio (`conflict`), la pantalla se vuelve a leer sola y pasa a
 * enseñar lo que hay.
 */
function FeedbackForm({ checkinId }: FormProps) {
  const { t } = useTranslation(['checkins']);
  const { showError } = useToast();
  const review = useReviewCheckin(checkinId);
  const { control, handleSubmit } = useForm<FeedbackFormValues>({
    resolver: zodResolver(feedbackFormSchema),
    defaultValues: EMPTY_FEEDBACK_FORM,
  });

  const send = handleSubmit(async (values) => {
    try {
      await review.mutateAsync(toFeedback(values));
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void send();
        },
      });
    }
  });

  return (
    <Card density="pro" testID="checkin-review-form">
      <Text variant="heading" accessibilityRole="header">
        {t('checkins:review.feedback.title')}
      </Text>
      <Controller
        control={control}
        name="feedback"
        render={({ field, fieldState }) => {
          const code = fieldState.error?.message;
          return (
            <Input
              testID="checkin-review-feedback"
              label={t('checkins:review.feedback.field')}
              helper={t('checkins:review.feedback.helper')}
              value={field.value}
              onChangeText={field.onChange}
              multiline
              autoCapitalize="sentences"
              error={
                isFeedbackErrorCode(code)
                  ? t(`checkins:review.feedback.errors.${code}`, { limit: FEEDBACK_MAX_LENGTH })
                  : undefined
              }
            />
          );
        }}
      />
      <Button
        testID="checkin-review-send"
        label={t('checkins:review.feedback.send')}
        onPress={() => void send()}
        loading={review.isPending}
        fullWidth
      />
    </Card>
  );
}

type DetailProps = { checkin: CheckinDetail };

/** El check-in abierto: quién lo envía y cuándo, sus respuestas y, según su estado, el formulario del comentario o el comentario dado. */
function ReviewDetail({ checkin }: DetailProps) {
  const { t } = useTranslation(['checkins']);
  const name = checkin.clientName ?? t('checkins:review.unnamed');
  const reviewed = checkin.status === 'reviewed';
  return (
    <Box gap={3} testID="checkin-review">
      <Card density="pro">
        <Text variant="heading" accessibilityRole="header">
          {t('checkins:review.detail.heading', { date: formatLocalDay(checkin.dueOn) })}
        </Text>
        <Text>{t('checkins:review.detail.from', { name })}</Text>
        <Text tone="secondary">
          {t('checkins:review.detail.sent', { date: formatLongDate(checkin.submittedAt) })}
        </Text>
        <Text variant="bodyStrong" testID="checkin-review-status">
          {reviewed
            ? t('checkins:records.status.reviewed')
            : t('checkins:records.status.submitted')}
        </Text>
        {checkin.reviewedAt === null ? null : (
          <Text tone="secondary">
            {t('checkins:review.detail.reviewedOn', { date: formatLongDate(checkin.reviewedAt) })}
          </Text>
        )}
      </Card>
      <AnswerList answers={checkin.answers} density="pro" />
      {reviewed ? (
        <Card density="pro" testID="checkin-review-given">
          <Text variant="heading" accessibilityRole="header">
            {t('checkins:review.feedback.given')}
          </Text>
          <Text>{checkin.feedback ?? t('checkins:review.feedback.none')}</Text>
        </Card>
      ) : (
        <FeedbackForm checkinId={checkin.id} />
      )}
    </Box>
  );
}

/**
 * Un check-in enviado por un cliente (T7.10, ADR 0067): sus respuestas y el comentario del profesional. Se abre desde la bandeja y
 * desde la pestaña «Check-ins» de la ficha. Un check-in que ya no se ve (el cliente dejó de serlo, no es suyo, aún está pendiente)
 * da «ya no está disponible» sin distinguir los casos. Abrirlo queda anotado a la vista del cliente (T9.7).
 */
export function ReviewCheckinScreen() {
  const { t } = useTranslation(['checkins']);
  const params = useLocalSearchParams<{ id: string }>();
  const record = useCheckinRecord(routeParam(params.id));
  useRefreshFailureToast(record);
  const checkin = record.data;
  useLogClientAccess(
    checkin ? { action: 'view_checkin', clientId: checkin.clientId, checkinId: checkin.id } : null,
  );

  let body;
  if (checkin === undefined) {
    body = (
      <QueryStatus
        query={record}
        loadingMessage={t('checkins:review.detail.loading')}
        retryLabel={t('checkins:review.detail.retry')}
      />
    );
  } else if (checkin === null) {
    body = (
      <Text tone="danger" accessibilityRole="alert" testID="checkin-review-gone">
        {t('checkins:review.detail.gone')}
      </Text>
    );
  } else {
    body = <ReviewDetail checkin={checkin} />;
  }

  return (
    <>
      <StackHeader title={t('checkins:review.detail.title')} />
      <Screen density="pro">{body}</Screen>
    </>
  );
}
