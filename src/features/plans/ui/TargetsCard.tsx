import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { useToast } from '@/features/feedback';
import { Box, Button, Card, Input, Text } from '@/ui/primitives';

import {
  TARGET_METRICS,
  hasTargets,
  isTargetsFormErrorCode,
  targetsFormSchema,
  targetsToForm,
  toTargets,
  type DietTargets,
  type TargetsFormValues,
} from '../domain/diet-targets';
import { isStaleEdit } from '../domain/stale-edit';
import { useUpdateTargets } from '../hooks/use-plan-structure';
import { formatMetricValue, useMetricLabels } from './target-labels';

type FormProps = { planId: string; targets: DietTargets; updatedAt: string; onDone: () => void };

/** Los cuatro campos de los objetivos (kcal, proteínas, carbohidratos, grasas), cada uno opcional. */
function TargetsForm({ planId, targets, updatedAt, onDone }: FormProps) {
  const { t } = useTranslation(['plans']);
  const { showError } = useToast();
  const updateTargets = useUpdateTargets(planId);
  const { control, handleSubmit } = useForm<TargetsFormValues>({
    resolver: zodResolver(targetsFormSchema),
    defaultValues: targetsToForm(targets),
  });
  // Un mapa literal: el comprobador de claves de i18n no ve las compuestas.
  const fieldLabels = {
    kcal: t('plans:builder.targets.fields.kcal'),
    proteinG: t('plans:builder.targets.fields.proteinG'),
    carbsG: t('plans:builder.targets.fields.carbsG'),
    fatG: t('plans:builder.targets.fields.fatG'),
  };

  const submit = handleSubmit((values) => {
    const input = toTargets(values);
    if (input === null) {
      return;
    }
    updateTargets.mutate(
      { targets: input, updatedAt },
      {
        onSuccess: onDone,
        onError: (error) => {
          // Otro cambió los objetivos antes (T4.14): se cierra el formulario para ver lo que hay ahora.
          if (isStaleEdit(error)) {
            onDone();
          }
          showError(error, {
            onRetry: () => {
              void submit();
            },
          });
        },
      },
    );
  });

  return (
    <Box gap={3} testID="targets-form">
      <Text variant="secondary" tone="secondary">
        {t('plans:builder.targets.formHint')}
      </Text>
      {TARGET_METRICS.map((metric) => (
        <Controller
          key={metric}
          control={control}
          name={metric}
          render={({ field, fieldState }) => {
            const code = fieldState.error?.message;
            return (
              <Input
                testID={`target-${metric}`}
                label={fieldLabels[metric]}
                value={field.value}
                onChangeText={field.onChange}
                inputMode="decimal"
                error={
                  isTargetsFormErrorCode(code) ? t(`plans:builder.validation.${code}`) : undefined
                }
              />
            );
          }}
        />
      ))}
      <Box row wrap gap={2}>
        <Button
          testID="targets-save"
          label={t('plans:builder.targets.save')}
          onPress={() => void submit()}
          loading={updateTargets.isPending}
        />
        <Button
          testID="targets-cancel"
          variant="secondary"
          label={t('plans:builder.targets.cancel')}
          onPress={onDone}
        />
      </Box>
    </Box>
  );
}

type Props = {
  planId: string;
  targets: DietTargets;
  /** La marca del plan (`updated_at`) tal como se leyó: lo que la edición devuelve para no pisar un cambio ajeno (T4.14). */
  updatedAt: string;
  /** El plan admite cambios (no está archivado): sin esto los objetivos solo se leen. */
  editable: boolean;
};

/**
 * Los objetivos diarios de la dieta (T4.10, ADR 0037): kcal, proteínas, carbohidratos y grasas, cada uno opcional, con «Fijar
 * objetivo» o «Cambiar objetivo» si el plan se puede editar. Con ellos fijados, cada día del plan avisa cuando se aparta
 * (`TargetNotice`).
 */
export function TargetsCard({ planId, targets, updatedAt, editable }: Props) {
  const { t } = useTranslation(['plans']);
  const labels = useMetricLabels();
  const [editing, setEditing] = useState(false);
  const fixed = hasTargets(targets);

  return (
    <Card density="pro" testID="targets-card">
      <Text variant="heading" accessibilityRole="header">
        {t('plans:builder.targets.title')}
      </Text>
      {editing ? (
        <TargetsForm
          planId={planId}
          targets={targets}
          updatedAt={updatedAt}
          onDone={() => {
            setEditing(false);
          }}
        />
      ) : (
        <>
          {fixed ? (
            <Box gap={1} testID="targets-values">
              {TARGET_METRICS.map((metric) => {
                const value = targets[metric];
                return value === null ? null : (
                  <Text key={metric} testID={`targets-value-${metric}`}>
                    {t('plans:builder.targets.value', {
                      metric: labels[metric].name,
                      value: formatMetricValue(metric, value),
                      unit: labels[metric].unit,
                    })}
                  </Text>
                );
              })}
            </Box>
          ) : (
            <Text tone="secondary" testID="targets-none">
              {editable ? t('plans:builder.targets.none') : t('plans:builder.targets.noneReadOnly')}
            </Text>
          )}
          {editable ? (
            <Button
              testID="targets-edit"
              variant="secondary"
              label={fixed ? t('plans:builder.targets.change') : t('plans:builder.targets.set')}
              onPress={() => {
                setEditing(true);
              }}
            />
          ) : null}
        </>
      )}
    </Card>
  );
}
