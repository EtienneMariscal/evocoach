import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Controller, useForm, type Resolver } from 'react-hook-form';
import { View } from 'react-native';

import { useTranslation } from '@/core/i18n';
import { formatDayInput } from '@/core/utils/day-input';
import { toLocalDate } from '@/core/utils/local-date';
import { QueryStatus, useRefreshErrorToast, useToast } from '@/features/feedback';
import { Box, Button, Card, Input, RadioOption, Text } from '@/ui/primitives';
import { createStyles } from '@/ui/theme';

import {
  isPhotoFormErrorCode,
  photoFormSchema,
  toPhotoDetails,
  type PhotoDetails,
  type PhotoFormValues,
} from '../domain/photo-form';
import { PHOTO_POSES, type PhotoPose } from '../domain/photo-rules';
import { useGrantPhotoConsent, usePhotoConsent } from '../hooks/use-photo-consent';

/**
 * Se valida contra el día de HOY en el momento de comprobar, no el de cuando se abrió la pantalla: pasada la medianoche con el
 * formulario abierto, «hoy» ya es otro día.
 */
const resolver: Resolver<PhotoFormValues> = (values, context, options) =>
  zodResolver(photoFormSchema(toLocalDate()))(values, context, options);

const useStyles = createStyles((theme) => ({
  track: {
    height: theme.space[2],
    borderRadius: theme.radius.full,
    backgroundColor: theme.color.bg.subtle,
    overflow: 'hidden',
  },
  bar: {
    height: theme.space[2],
    borderRadius: theme.radius.full,
    backgroundColor: theme.color.brand.accent,
  },
}));

/** Cuánto se ha subido: el número y una barra (el avance nunca va solo por la barra). Sin región viva: cambia varias veces por segundo. */
function UploadProgress({ percent }: { percent: number }) {
  const { t } = useTranslation(['photos']);
  const styles = useStyles();
  return (
    <Box
      gap={2}
      testID="photo-progress"
      accessibilityRole="progressbar"
      accessibilityLabel={t('photos:save.uploading')}
      accessibilityValue={{ min: 0, max: 100, now: percent }}
    >
      <Text tone="secondary" accessibilityLiveRegion="polite">
        {t('photos:save.uploading')}
      </Text>
      <Text variant="label">{t('photos:save.progress', { percent })}</Text>
      <View style={styles.track}>
        <View testID="photo-progress-bar" style={[styles.bar, { width: `${percent}%` }]} />
      </View>
    </Box>
  );
}

/** El permiso de las fotos, pedido en el momento de guardar la primera (RGPD art. 9: son datos de salud). */
function ConsentCard() {
  const { t } = useTranslation(['photos']);
  const { showError } = useToast();
  const { grant, isPending } = useGrantPhotoConsent();

  const give = async () => {
    try {
      await grant();
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void give();
        },
      });
    }
  };

  return (
    <Card testID="photo-consent">
      <Text variant="heading" accessibilityRole="header">
        {t('photos:save.consent.title')}
      </Text>
      <Text>{t('photos:save.consent.body')}</Text>
      <Button
        testID="photo-consent-grant"
        label={t('photos:save.consent.grant')}
        accessibilityHint={t('photos:save.consent.grantHint')}
        loading={isPending}
        onPress={() => void give()}
        fullWidth
      />
    </Card>
  );
}

type FormProps = {
  /** Sube la foto con esos datos; no devuelve hasta que termina (el botón sigue ocupado mientras tanto). */
  onSave: (details: PhotoDetails) => Promise<void>;
  /** Cuánto lleva subido (0–100), o `null` si no se está subiendo nada. */
  percent: number | null;
};

/** Postura y día de la foto, y el botón de guardar. */
function SaveForm({ onSave, percent }: FormProps) {
  const { t } = useTranslation(['photos']);
  const [initialDate] = useState(() => formatDayInput(new Date()));
  const { control, handleSubmit, setValue } = useForm<PhotoFormValues>({
    resolver,
    defaultValues: { pose: null, date: initialDate },
  });
  const uploading = percent !== null;

  const submit = handleSubmit(async (values) => {
    const details = toPhotoDetails(values, toLocalDate());
    if (details !== null) {
      await onSave(details);
    }
  });

  return (
    <Card testID="photo-save-form">
      <Text variant="heading" accessibilityRole="header">
        {t('photos:save.title')}
      </Text>
      <Controller
        control={control}
        name="pose"
        render={({ field, fieldState }) => {
          const code = fieldState.error?.message;
          return (
            <Box gap={1}>
              <Text variant="label">{t('photos:save.pose.label')}</Text>
              <Box accessibilityRole="radiogroup" accessibilityLabel={t('photos:save.pose.label')}>
                {PHOTO_POSES.map((pose: PhotoPose) => (
                  <RadioOption
                    key={pose}
                    testID={`photo-pose-${pose}`}
                    label={t(`photos:save.pose.${pose}`)}
                    selected={field.value === pose}
                    disabled={uploading}
                    onSelect={() => {
                      field.onChange(pose);
                    }}
                  />
                ))}
              </Box>
              {isPhotoFormErrorCode(code) ? (
                <Text tone="danger" accessibilityRole="alert" testID="photo-pose-error">
                  {t(`photos:save.validation.${code}`)}
                </Text>
              ) : null}
            </Box>
          );
        }}
      />
      <Controller
        control={control}
        name="date"
        render={({ field, fieldState }) => {
          const code = fieldState.error?.message;
          return (
            <Box gap={2}>
              <Input
                testID="photo-date"
                label={t('photos:save.date.label')}
                helper={t('photos:save.date.hint')}
                value={field.value}
                onChangeText={field.onChange}
                disabled={uploading}
                inputMode="numeric"
                autoCorrect={false}
                autoCapitalize="none"
                maxLength={10}
                error={isPhotoFormErrorCode(code) ? t(`photos:save.validation.${code}`) : undefined}
              />
              <Box row>
                <Button
                  testID="photo-today"
                  variant="secondary"
                  label={t('photos:save.date.today')}
                  disabled={uploading}
                  onPress={() => {
                    setValue('date', formatDayInput(new Date()), { shouldValidate: true });
                  }}
                />
              </Box>
            </Box>
          );
        }}
      />
      {percent === null ? null : <UploadProgress percent={percent} />}
      <Button
        testID="photo-save"
        label={t('photos:save.submit')}
        accessibilityHint={t('photos:save.submitHint')}
        disabled={uploading}
        onPress={() => void submit()}
        fullWidth
      />
    </Card>
  );
}

type SectionProps = FormProps;

/**
 * Lo que sigue a una foto preparada (T7.2, ADR 0059): primero el permiso de las fotos (si aún no se ha dado), después la postura, el
 * día y «Guardar». Hasta saber si hay permiso no se enseña el formulario (ni un «sin permiso» antes de tiempo).
 */
export function PhotoSaveSection({ onSave, percent }: SectionProps) {
  const { t } = useTranslation(['photos']);
  const consent = usePhotoConsent();
  useRefreshErrorToast(consent);
  if (consent.data === undefined) {
    return (
      <QueryStatus
        query={consent}
        loadingMessage={t('photos:save.consent.checking')}
        retryLabel={t('photos:save.consent.retry')}
      />
    );
  }
  return consent.data ? <SaveForm onSave={onSave} percent={percent} /> : <ConsentCard />;
}
