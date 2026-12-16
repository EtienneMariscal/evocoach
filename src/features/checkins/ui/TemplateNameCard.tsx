import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { useToast } from '@/features/feedback';
import { Box, Button, Card, Input, Text } from '@/ui/primitives';

import type { CheckinTemplate } from '../domain/question';
import {
  TEMPLATE_NAME_MAX_LENGTH,
  isTemplateFormErrorCode,
  templateFormSchema,
  toTemplateName,
  type TemplateFormValues,
} from '../domain/template-form';
import { useRenameCheckinTemplate } from '../hooks/use-checkins';

type Props = {
  template: Pick<CheckinTemplate, 'id' | 'name'>;
};

/**
 * El nombre del cuestionario y cómo cambiarlo (T7.6, ADR 0063). «Cambiar el nombre» abre el campo ya relleno con el nombre de
 * ahora; guardar espera a que el servidor lo confirme y, si falla, deja el campo abierto y avisa con «Reintentar».
 */
export function TemplateNameCard({ template }: Props) {
  const { t } = useTranslation(['checkins']);
  const { showError } = useToast();
  const rename = useRenameCheckinTemplate(template.id);
  const [editing, setEditing] = useState(false);
  const { control, handleSubmit, reset } = useForm<TemplateFormValues>({
    resolver: zodResolver(templateFormSchema),
    defaultValues: { name: template.name },
  });

  const save = handleSubmit(async (values) => {
    const name = toTemplateName(values);
    if (name === null) {
      return;
    }
    try {
      await rename.mutateAsync(name);
      setEditing(false);
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void save();
        },
      });
    }
  });

  if (!editing) {
    return (
      <Card density="pro" testID="checkin-template-name-card">
        <Text variant="heading" accessibilityRole="header">
          {template.name}
        </Text>
        <Button
          testID="checkin-template-rename-open"
          variant="secondary"
          label={t('checkins:builder.rename.open')}
          onPress={() => {
            reset({ name: template.name });
            setEditing(true);
          }}
        />
      </Card>
    );
  }
  return (
    <Card density="pro" testID="checkin-template-name-card">
      <Controller
        control={control}
        name="name"
        render={({ field, fieldState }) => {
          const code = fieldState.error?.message;
          return (
            <Input
              testID="checkin-template-rename-field"
              label={t('checkins:builder.rename.field')}
              value={field.value}
              onChangeText={field.onChange}
              autoCapitalize="sentences"
              maxLength={TEMPLATE_NAME_MAX_LENGTH}
              error={
                isTemplateFormErrorCode(code) ? t(`checkins:form.validation.${code}`) : undefined
              }
            />
          );
        }}
      />
      <Box row wrap gap={2}>
        <Button
          testID="checkin-template-rename-save"
          label={t('checkins:builder.rename.save')}
          onPress={() => void save()}
          loading={rename.isPending}
        />
        <Button
          testID="checkin-template-rename-cancel"
          variant="secondary"
          label={t('checkins:builder.rename.cancel')}
          disabled={rename.isPending}
          onPress={() => {
            setEditing(false);
          }}
        />
      </Box>
    </Card>
  );
}
