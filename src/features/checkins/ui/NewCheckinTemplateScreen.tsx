import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { useToast } from '@/features/feedback';
import { Button, Input, Screen, StackHeader, Text } from '@/ui/primitives';

import {
  EMPTY_TEMPLATE_FORM,
  TEMPLATE_NAME_MAX_LENGTH,
  isTemplateFormErrorCode,
  templateFormSchema,
  toTemplateName,
  type TemplateFormValues,
} from '../domain/template-form';
import { useCreateCheckinTemplate } from '../hooks/use-checkins';

/**
 * El alta de un cuestionario vacío (T7.6, ADR 0063): solo su nombre. Al crearlo se abre su constructor (sin dejar el alta en la
 * pila: volver atrás lleva a la lista). Un fallo sale como aviso con «Reintentar».
 */
export function NewCheckinTemplateScreen() {
  const { t } = useTranslation(['checkins']);
  const router = useRouter();
  const { showError } = useToast();
  const create = useCreateCheckinTemplate();
  const { control, handleSubmit } = useForm<TemplateFormValues>({
    resolver: zodResolver(templateFormSchema),
    defaultValues: EMPTY_TEMPLATE_FORM,
  });

  const submit = handleSubmit((values) => {
    const name = toTemplateName(values);
    if (name === null) {
      return;
    }
    create.mutate(name, {
      onSuccess: (id) => {
        router.replace(`/professional/checkin-template/${id}`);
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
    <>
      <StackHeader title={t('checkins:form.newTitle')} />
      <Screen density="pro">
        <Text tone="secondary">{t('checkins:form.intro')}</Text>
        <Controller
          control={control}
          name="name"
          render={({ field, fieldState }) => {
            const code = fieldState.error?.message;
            return (
              <Input
                testID="checkin-template-name"
                label={t('checkins:form.fields.name')}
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
        <Button
          testID="checkin-template-create"
          label={t('checkins:form.save')}
          onPress={() => void submit()}
          loading={create.isPending}
          fullWidth
        />
      </Screen>
    </>
  );
}
