import { zodResolver } from '@hookform/resolvers/zod';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { routeParam } from '@/core/utils/route-param';
import { useToast } from '@/features/feedback';
import { Box, Button, Card, Input, RadioOption, Screen, StackHeader, Text } from '@/ui/primitives';
import type { Density } from '@/ui/theme';

import {
  EMPTY_REPORT_FORM,
  REPORT_DETAILS_MAX_LENGTH,
  REPORT_REASONS,
  reportFormSchema,
  toReport,
  type ReportFormValues,
  type ReportTarget,
} from '../domain/report-form';
import { useSendReport } from '../hooks/use-send-report';

function ReportSent({ density, byClient }: { density: Density; byClient: boolean }) {
  const { t } = useTranslation(['reports']);
  const router = useRouter();
  return (
    <Card density={density} testID="report-sent">
      <Text variant="heading" accessibilityRole="header" accessibilityLiveRegion="polite">
        {t('reports:sent.title')}
      </Text>
      <Text>{t('reports:sent.next')}</Text>
      <Text tone="secondary">
        {byClient ? t('reports:sent.leave.client') : t('reports:sent.leave.professional')}
      </Text>
      <Button
        label={t('reports:sent.back')}
        onPress={() => {
          router.back();
        }}
        fullWidth
      />
    </Card>
  );
}

/**
 * Denunciar a la otra persona del vínculo, o una foto suya (ADR 0113): un motivo y qué es. Lo escrito no se pierde si falla el envío. Al terminar dice
 * qué pasa ahora y cómo cortar el vínculo, que denunciar no lo corta.
 */
function ReportForm({ target }: { target: ReportTarget }) {
  const { t } = useTranslation(['reports']);
  const { showError } = useToast();
  const byClient = target.clientId === null;
  const density: Density = byClient ? 'client' : 'pro';
  const report = useSendReport();
  const { control, handleSubmit } = useForm<ReportFormValues>({
    resolver: zodResolver(reportFormSchema(target)),
    defaultValues: EMPTY_REPORT_FORM,
  });

  const send = handleSubmit(async (values) => {
    const next = toReport(values, target);
    if (next === null) {
      return;
    }
    try {
      await report.mutateAsync(next);
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void send();
        },
      });
    }
  });

  if (report.isSuccess) {
    return (
      <Screen density={density}>
        <ReportSent density={density} byClient={byClient} />
      </Screen>
    );
  }
  return (
    <Screen density={density}>
      <Text>{byClient ? t('reports:intro.client') : t('reports:intro.professional')}</Text>
      {target.photoId === null ? null : (
        <Text testID="report-photo-note">{t('reports:photo')}</Text>
      )}
      <Text tone="secondary">{t('reports:emergency')}</Text>
      <Controller
        control={control}
        name="reason"
        render={({ field, fieldState }) => (
          <Box gap={1}>
            <Text variant="heading" accessibilityRole="header">
              {t('reports:reason')}
            </Text>
            <Box accessibilityRole="radiogroup" accessibilityLabel={t('reports:reason')}>
              {REPORT_REASONS.map((reason) => (
                <RadioOption
                  key={reason}
                  testID={`report-reason-${reason}`}
                  label={t(`reports:reasons.${reason}`)}
                  selected={field.value === reason}
                  onSelect={() => {
                    field.onChange(reason);
                  }}
                />
              ))}
            </Box>
            {fieldState.invalid ? (
              <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
                {t('reports:errors.reason')}
              </Text>
            ) : null}
          </Box>
        )}
      />
      <Controller
        control={control}
        name="details"
        render={({ field, fieldState }) => (
          <Input
            testID="report-details"
            label={
              target.photoId === null ? t('reports:details.label') : t('reports:details.optional')
            }
            helper={target.photoId === null ? t('reports:details.helper') : undefined}
            value={field.value}
            onChangeText={field.onChange}
            multiline
            autoCapitalize="sentences"
            maxLength={REPORT_DETAILS_MAX_LENGTH}
            error={fieldState.invalid ? t('reports:errors.details') : undefined}
          />
        )}
      />
      <Text variant="secondary" tone="secondary">
        {t('reports:truth')}
      </Text>
      <Button
        testID="report-send"
        label={t('reports:send')}
        onPress={() => void send()}
        loading={report.isPending}
        fullWidth
      />
    </Screen>
  );
}

/** El cliente denuncia a su profesional. */
export function ReportProfessionalScreen() {
  const { t } = useTranslation(['reports']);
  return (
    <>
      <StackHeader title={t('reports:title')} />
      <ReportForm target={{ clientId: null, photoId: null }} />
    </>
  );
}

/** El profesional denuncia a un cliente o, con `photoId` en la ruta, una de sus fotos. */
export function ReportClientScreen() {
  const { t } = useTranslation(['reports']);
  const params = useLocalSearchParams<{ id: string; photoId?: string }>();
  const photoId = routeParam(params.photoId);
  return (
    <>
      <StackHeader title={t('reports:title')} />
      <ReportForm
        target={{ clientId: routeParam(params.id), photoId: photoId === '' ? null : photoId }}
      />
    </>
  );
}
