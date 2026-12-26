import { zodResolver } from '@hookform/resolvers/zod';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Controller, useForm } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { useToast } from '@/features/feedback';
import { Box, Button, Input, RadioOption, Screen, StackHeader, Text } from '@/ui/primitives';

import { PLAN_KINDS, type PlanKind } from '../domain/plan';
import {
  EMPTY_PLAN_FORM,
  PLAN_NAME_MAX_LENGTH,
  isPlanFormErrorCode,
  planFormSchema,
  toPlanInput,
  type PlanFormValues,
} from '../domain/plan-form';
import { useCreatePlan } from '../hooks/use-plans';

type FormProps = {
  /** El cliente del plan, o `null` si se crea una plantilla. */
  clientId: string | null;
};

/** El formulario del alta de un plan vacío: tipo (dieta o rutina) y nombre. */
function NewPlanForm({ clientId }: FormProps) {
  const { t } = useTranslation(['plans']);
  const router = useRouter();
  const { showError } = useToast();
  const create = useCreatePlan(clientId);
  const { control, handleSubmit } = useForm<PlanFormValues>({
    resolver: zodResolver(planFormSchema),
    defaultValues: EMPTY_PLAN_FORM,
  });
  const isTemplate = clientId === null;

  const labels: Record<PlanKind, string> = {
    diet: t('plans:kinds.diet'),
    routine: t('plans:kinds.routine'),
  };
  const descriptions: Record<PlanKind, string> = {
    diet: t('plans:form.kindDescription.diet'),
    routine: t('plans:form.kindDescription.routine'),
  };

  const submit = handleSubmit((values) => {
    const input = toPlanInput(values);
    if (input === null) {
      return;
    }
    create.mutate(input, {
      onSuccess: () => {
        router.back();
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
    <Screen density="pro">
      <Text tone="secondary">
        {isTemplate ? t('plans:form.intro.template') : t('plans:form.intro.client')}
      </Text>
      <Controller
        control={control}
        name="kind"
        render={({ field, fieldState }) => {
          const code = fieldState.error?.message;
          return (
            <Box gap={1}>
              <Text variant="label">{t('plans:form.fields.kind')}</Text>
              <Box accessibilityRole="radiogroup" testID="plan-kind">
                {PLAN_KINDS.map((kind) => (
                  <RadioOption
                    key={kind}
                    testID={`plan-kind-${kind}`}
                    label={labels[kind]}
                    description={descriptions[kind]}
                    selected={field.value === kind}
                    onSelect={() => {
                      field.onChange(kind);
                    }}
                  />
                ))}
              </Box>
              {isPlanFormErrorCode(code) ? (
                <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
                  {t(`plans:form.validation.${code}`)}
                </Text>
              ) : null}
            </Box>
          );
        }}
      />
      <Controller
        control={control}
        name="name"
        render={({ field, fieldState }) => {
          const code = fieldState.error?.message;
          return (
            <Input
              testID="plan-name"
              label={t('plans:form.fields.name')}
              value={field.value}
              onChangeText={field.onChange}
              autoCapitalize="sentences"
              maxLength={PLAN_NAME_MAX_LENGTH}
              error={isPlanFormErrorCode(code) ? t(`plans:form.validation.${code}`) : undefined}
            />
          );
        }}
      />
      {isTemplate ? null : <Text tone="secondary">{t('plans:form.draftHint')}</Text>}
      <Button
        label={isTemplate ? t('plans:form.save.template') : t('plans:form.save.client')}
        onPress={() => void submit()}
        loading={create.isPending}
        fullWidth
      />
    </Screen>
  );
}

/**
 * Alta de un plan vacío (T4.7). Sin parámetro en la ruta es una plantilla; con `clientId` es un plan de ese cliente (la RLS exige
 * que sea un cliente con vínculo activo del profesional: si no, la base rechaza el alta y se enseña el error). Nace en borrador.
 */
export function NewPlanScreen() {
  const { t } = useTranslation(['plans']);
  const params = useLocalSearchParams<{ clientId?: string }>();
  const raw = Array.isArray(params.clientId) ? params.clientId[0] : params.clientId;
  const clientId = raw === undefined || raw === '' ? null : raw;
  return (
    <>
      <StackHeader
        title={
          clientId === null ? t('plans:form.newTitle.template') : t('plans:form.newTitle.client')
        }
      />
      <NewPlanForm clientId={clientId} />
    </>
  );
}
