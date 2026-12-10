import { zodResolver } from '@hookform/resolvers/zod';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Controller, useForm, useWatch, type Resolver } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { formatDayInput, parseDayInput } from '@/core/utils/day-input';
import { toLocalDate } from '@/core/utils/local-date';
import { useToast } from '@/features/feedback';
import { Box, Button, Input, RadioOption, Screen, StackHeader, Text } from '@/ui/primitives';

import {
  isMeasurementFormErrorCode,
  measurementFormSchema,
  toMeasurementInput,
  type MeasurementFormValues,
} from '../domain/measurement-form';
import {
  DEFAULT_MEASUREMENT_TYPE,
  MEASUREMENT_RANGES,
  MEASUREMENT_TYPES,
  isMeasurementType,
  measurementOn,
  type MeasurementType,
} from '../domain/measurements';
import { useMeasurementHistory, useSaveMeasurement } from '../hooks/use-measurements';
import { useMeasurementText } from './measurement-text';

/**
 * Se valida contra el día de HOY en el momento de comprobar, no el de cuando se abrió la pantalla: pasada la medianoche con el
 * formulario abierto, «hoy» ya es otro día.
 */
const resolver: Resolver<MeasurementFormValues> = (values, context, options) =>
  zodResolver(measurementFormSchema(toLocalDate()))(values, context, options);

/** El tipo con el que se abre el formulario: el de la ruta (`?type=`) si es uno que existe; si no, el primero. */
function initialTypeFrom(param: string | string[] | undefined): MeasurementType {
  const first = Array.isArray(param) ? param[0] : param;
  return isMeasurementType(first) ? first : DEFAULT_MEASUREMENT_TYPE;
}

/**
 * Registrar una medida de un día (T5.7, ADR 0053): el tipo (cintura, cadera, pecho, brazo, muslo o % de grasa), el valor (coma o
 * punto, en la unidad del tipo) y el día (`dd/mm/aaaa`, hoy por defecto). Cada tipo tiene su rango. Un tipo solo tiene una medida
 * por día: si ese día ya tiene una, el campo del día avisa de que se sustituirá (se actualiza SU fila). Al guardar (en la cola del
 * dispositivo, T6.6b: no espera al servidor) vuelve a la pantalla anterior con el historial ya con la medida nueva; si falla, el
 * aviso lleva el texto de su código y «Reintentar», y el formulario conserva lo escrito.
 */
export function NewMeasurementScreen() {
  const { t } = useTranslation(['tracking']);
  const router = useRouter();
  const params = useLocalSearchParams<{ type?: string | string[] }>();
  const { showError } = useToast();
  const text = useMeasurementText();
  const { save, isPending } = useSaveMeasurement();
  const mounted = useRef(true);
  const [initialDate] = useState(() => formatDayInput(new Date()));
  const [initialType] = useState(() => initialTypeFrom(params.type));
  const { control, handleSubmit, setValue, clearErrors } = useForm<MeasurementFormValues>({
    resolver,
    defaultValues: { type: initialType, value: '', date: initialDate },
  });
  const type = useWatch({ control, name: 'type' });
  const typedDate = useWatch({ control, name: 'date' });
  const history = useMeasurementHistory(type);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const typedDay = parseDayInput(typedDate);
  const existing =
    typedDay === null || history.data === undefined
      ? undefined
      : measurementOn(history.data, type, typedDay);

  /** El texto de un código de validación; el del rango cita el tipo y sus límites (cada tipo tiene los suyos). */
  const errorText = (code: unknown): string | undefined => {
    if (!isMeasurementFormErrorCode(code)) {
      return undefined;
    }
    const range = MEASUREMENT_RANGES[type];
    return t(`tracking:measurements.validation.${code}`, {
      name: text.names[type],
      min: text.value(type, range.min),
      max: text.value(type, range.max),
    });
  };

  // `save` lanza el fallo (y no un callback de `mutate`): el aviso sale aunque la pantalla se haya cerrado mientras guardaba.
  const send = async (values: MeasurementFormValues) => {
    const input = toMeasurementInput(values, toLocalDate());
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
      <StackHeader title={t('tracking:measurements.form.title')} />
      <Screen>
        <Box gap={1}>
          <Text variant="label">{t('tracking:measurements.form.type')}</Text>
          <Box
            accessibilityRole="radiogroup"
            accessibilityLabel={t('tracking:measurements.form.type')}
          >
            {MEASUREMENT_TYPES.map((option) => (
              <RadioOption
                key={option}
                testID={`measurement-form-type-${option}`}
                label={text.names[option]}
                selected={option === type}
                onSelect={() => {
                  setValue('type', option);
                  // El rango de un tipo no es el de otro: un error de rango del anterior ya no vale.
                  clearErrors('value');
                }}
              />
            ))}
          </Box>
        </Box>
        <Controller
          control={control}
          name="value"
          render={({ field, fieldState }) => (
            <Input
              testID="measurement-value"
              label={t('tracking:measurements.form.value', { unit: text.unit(type) })}
              helper={t('tracking:measurements.form.valueHint')}
              value={field.value}
              onChangeText={field.onChange}
              inputMode="decimal"
              autoCorrect={false}
              autoCapitalize="none"
              maxLength={8}
              error={errorText(fieldState.error?.message)}
            />
          )}
        />
        <Controller
          control={control}
          name="date"
          render={({ field, fieldState }) => (
            <Box gap={2}>
              <Input
                testID="measurement-date"
                label={t('tracking:measurements.form.date')}
                helper={
                  existing === undefined
                    ? t('tracking:measurements.form.dateHint')
                    : t('tracking:measurements.form.replaces', {
                        value: text.value(type, existing.value),
                        name: text.names[type],
                      })
                }
                value={field.value}
                onChangeText={field.onChange}
                inputMode="numeric"
                autoCorrect={false}
                autoCapitalize="none"
                maxLength={10}
                error={errorText(fieldState.error?.message)}
              />
              <Box row>
                <Button
                  testID="measurement-today"
                  variant="secondary"
                  label={t('tracking:measurements.form.today')}
                  onPress={() => {
                    setValue('date', formatDayInput(new Date()), { shouldValidate: true });
                  }}
                />
              </Box>
            </Box>
          )}
        />
        <Button
          testID="measurement-save"
          label={t('tracking:measurements.form.save')}
          onPress={() => void submit()}
          loading={isPending}
          fullWidth
        />
      </Screen>
    </>
  );
}
