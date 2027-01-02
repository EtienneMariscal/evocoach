import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Controller, useForm, useWatch, type Resolver } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { formatDayInput, parseDayInput } from '@/core/utils/day-input';
import { formatDecimal } from '@/core/utils/format-number';
import { toLocalDate } from '@/core/utils/local-date';
import { stepDecimal } from '@/core/utils/step-decimal';
import { useToast } from '@/features/feedback';
import { Box, Button, Input, Screen, StackHeader, StepperInput } from '@/ui/primitives';

import { WEIGHT_MAX_KG, WEIGHT_MIN_KG, weightBefore, weightOn } from '../domain/weight';
import {
  isWeightFormErrorCode,
  toWeightInput,
  weightFormSchema,
  type WeightFormValues,
} from '../domain/weight-form';
import { useSaveWeight, useWeightHistory } from '../hooks/use-weight';
import { formatDay } from './format-day';

/** Lo que mueven «−» y «+»: una décima, lo que marca una báscula. */
const STEP_KG = 0.1;

/**
 * Se valida contra el día de HOY en el momento de comprobar, no el de cuando se abrió la pantalla: pasada la medianoche con el
 * formulario abierto, «hoy» ya es otro día.
 */
const resolver: Resolver<WeightFormValues> = (values, context, options) =>
  zodResolver(weightFormSchema(toLocalDate()))(values, context, options);

/**
 * Registrar el peso de un día (T5.6, ADR 0050): los kilos (coma o punto, o de décima en décima con «−» y «+», ADR 0111) y el día (`dd/mm/aaaa`, hoy por defecto). Un día solo
 * tiene un peso: si ese día ya tiene uno, el campo del día avisa de que se sustituirá (se actualiza SU fila, no se crea otra). Al
 * guardar (en la cola del dispositivo, T6.6b: no espera al servidor) vuelve a la pantalla anterior con el historial ya con el peso
 * nuevo; si falla, el aviso lleva el texto de su código y «Reintentar», y el formulario conserva lo escrito.
 */
export function NewWeightScreen() {
  const { t } = useTranslation(['tracking']);
  const router = useRouter();
  const { showError } = useToast();
  const { save, isPending } = useSaveWeight();
  const history = useWeightHistory();
  const mounted = useRef(true);
  const [initialDate] = useState(() => formatDayInput(new Date()));
  const { control, handleSubmit, setValue } = useForm<WeightFormValues>({
    resolver,
    defaultValues: { value: '', date: initialDate },
  });
  const typedDate = useWatch({ control, name: 'date' });

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const typedDay = parseDayInput(typedDate);
  const existing =
    typedDay === null || history.data === undefined ? undefined : weightOn(history.data, typedDay);
  const before =
    typedDay === null || history.data === undefined
      ? undefined
      : weightBefore(history.data, typedDay);
  // El campo no se rellena solo (se guardaría un peso que nadie ha mirado): el primer toque parte del de ese día o del anterior.
  const step = (text: string, direction: 1 | -1) =>
    stepDecimal(text, direction, {
      step: STEP_KG,
      min: WEIGHT_MIN_KG,
      max: WEIGHT_MAX_KG,
      from: (existing ?? before)?.valueKg,
    });
  const stepText = { step: formatDecimal(STEP_KG) };

  // `save` lanza el fallo (y no un callback de `mutate`): el aviso sale aunque la pantalla se haya cerrado mientras guardaba.
  const send = async (values: WeightFormValues) => {
    const input = toWeightInput(values, toLocalDate());
    if (input === null) {
      return;
    }
    try {
      await save(input);
      if (mounted.current) {
        if (router.canGoBack()) {
          router.back();
        } else {
          router.replace('/client/progress');
        }
      }
    } catch (error) {
      showError(error, {
        onRetry: () => {
          void submit();
        },
      });
    }
  };
  const submit = () => handleSubmit(send)();

  return (
    <>
      <StackHeader title={t('tracking:weight.form.title')} />
      <Screen>
        <Controller
          control={control}
          name="value"
          render={({ field, fieldState }) => {
            const code = fieldState.error?.message;
            return (
              <StepperInput
                testID="weight-value"
                label={t('tracking:weight.form.value')}
                helper={
                  before === undefined
                    ? t('tracking:weight.form.valueHint')
                    : t('tracking:weight.form.previous', {
                        value: formatDecimal(before.valueKg, 2),
                        date: formatDay(before.localDate),
                      })
                }
                lower={step(field.value, -1)}
                higher={step(field.value, 1)}
                lowerLabel={t('tracking:weight.form.lower', stepText)}
                higherLabel={t('tracking:weight.form.higher', stepText)}
                value={field.value}
                onChangeText={field.onChange}
                inputMode="decimal"
                autoCorrect={false}
                autoCapitalize="none"
                maxLength={8}
                error={
                  isWeightFormErrorCode(code) ? t(`tracking:weight.validation.${code}`) : undefined
                }
              />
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
                  testID="weight-date"
                  label={t('tracking:weight.form.date')}
                  helper={
                    existing === undefined
                      ? t('tracking:weight.form.dateHint')
                      : t('tracking:weight.form.replaces', {
                          value: formatDecimal(existing.valueKg, 2),
                        })
                  }
                  value={field.value}
                  onChangeText={field.onChange}
                  inputMode="numeric"
                  autoCorrect={false}
                  autoCapitalize="none"
                  maxLength={10}
                  error={
                    isWeightFormErrorCode(code)
                      ? t(`tracking:weight.validation.${code}`)
                      : undefined
                  }
                />
                <Box row>
                  <Button
                    testID="weight-today"
                    variant="secondary"
                    label={t('tracking:weight.form.today')}
                    onPress={() => {
                      setValue('date', formatDayInput(new Date()), { shouldValidate: true });
                    }}
                  />
                </Box>
              </Box>
            );
          }}
        />
        <Button
          testID="weight-save"
          label={t('tracking:weight.form.save')}
          onPress={() => void submit()}
          loading={isPending}
          fullWidth
        />
      </Screen>
    </>
  );
}
