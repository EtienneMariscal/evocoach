import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Controller, useForm, useWatch, type Resolver } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { formatDayInput, parseDayInput } from '@/core/utils/day-input';
import { formatDecimal } from '@/core/utils/format-number';
import { toLocalDate } from '@/core/utils/local-date';
import { useToast } from '@/features/feedback';
import { Box, Button, Input, Screen, StackHeader } from '@/ui/primitives';

import { weightOn } from '../domain/weight';
import {
  isWeightFormErrorCode,
  toWeightInput,
  weightFormSchema,
  type WeightFormValues,
} from '../domain/weight-form';
import { useSaveWeight, useWeightHistory } from '../hooks/use-weight';

/**
 * Se valida contra el día de HOY en el momento de comprobar, no el de cuando se abrió la pantalla: pasada la medianoche con el
 * formulario abierto, «hoy» ya es otro día.
 */
const resolver: Resolver<WeightFormValues> = (values, context, options) =>
  zodResolver(weightFormSchema(toLocalDate()))(values, context, options);

/**
 * Registrar el peso de un día (T5.6, ADR 0050): los kilos (coma o punto) y el día (`dd/mm/aaaa`, hoy por defecto). Un día solo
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
              <Input
                testID="weight-value"
                label={t('tracking:weight.form.value')}
                helper={t('tracking:weight.form.valueHint')}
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
