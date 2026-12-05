import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { useToast } from '@/features/feedback';
import { Box, Button, Input, Text } from '@/ui/primitives';

import {
  PLAN_NAME_MAX_LENGTH,
  isPlanFormErrorCode,
  templateNameFormSchema,
  toTemplateName,
  type TemplateNameFormValues,
} from '../domain/plan-form';
import { useSaveAsTemplate } from '../hooks/use-plans';

type Props = {
  planId: string;
  /** El nombre del plan: es el que se propone para la plantilla. */
  planName: string;
};

type FormProps = Props & { onClose: () => void };

function SaveAsTemplateForm({ planId, planName, onClose }: FormProps) {
  const { t } = useTranslation(['plans']);
  const router = useRouter();
  const { showError } = useToast();
  const save = useSaveAsTemplate(planId);
  const { control, handleSubmit } = useForm<TemplateNameFormValues>({
    resolver: zodResolver(templateNameFormSchema),
    defaultValues: { name: planName },
  });

  const submit = handleSubmit((values) => {
    const name = toTemplateName(values);
    if (name === null) {
      return;
    }
    save.mutate(name, {
      onSuccess: (templateId) => {
        onClose();
        router.push(`/professional/plan/${templateId}`);
      },
      onError: (error) => {
        showError(error, {
          onRetry: () => {
            void submit();
          },
        });
      },
    });
  });

  return (
    <Box gap={3} testID="save-as-template-form">
      <Text tone="secondary">{t('plans:builder.saveAsTemplate.hint')}</Text>
      <Controller
        control={control}
        name="name"
        render={({ field, fieldState }) => {
          const code = fieldState.error?.message;
          return (
            <Input
              testID="template-name"
              label={t('plans:builder.saveAsTemplate.nameLabel')}
              value={field.value}
              onChangeText={field.onChange}
              autoCapitalize="sentences"
              maxLength={PLAN_NAME_MAX_LENGTH}
              error={isPlanFormErrorCode(code) ? t(`plans:form.validation.${code}`) : undefined}
            />
          );
        }}
      />
      <Box row wrap gap={2}>
        <Button
          testID="template-save"
          label={t('plans:builder.saveAsTemplate.save')}
          onPress={() => void submit()}
          loading={save.isPending}
        />
        <Button
          testID="template-cancel"
          variant="secondary"
          label={t('plans:builder.actions.cancel')}
          disabled={save.isPending}
          onPress={onClose}
        />
      </Box>
    </Box>
  );
}

/**
 * «Guardar como plantilla» (T4.15, ADR 0042): en el plan de un cliente, copia el plan entero (días, comidas, alimentos o ejercicios,
 * y los objetivos) como una plantilla nueva de la Biblioteca, en borrador, con el nombre que se escriba (se propone el del plan). Al
 * terminar abre la plantilla: la cabecera con su nombre es la confirmación. El plan de origen no cambia.
 */
export function SaveAsTemplate({ planId, planName }: Props) {
  const { t } = useTranslation(['plans']);
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <Button
        testID="save-as-template"
        variant="secondary"
        label={t('plans:builder.saveAsTemplate.open')}
        onPress={() => {
          setOpen(true);
        }}
      />
    );
  }
  return (
    <SaveAsTemplateForm
      planId={planId}
      planName={planName}
      onClose={() => {
        setOpen(false);
      }}
    />
  );
}
