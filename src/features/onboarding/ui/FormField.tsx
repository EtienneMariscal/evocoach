import { Controller, type Control, type FieldPath, type FieldValues } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { Input, Text, type InputProps } from '@/ui/primitives';

import { isValidationCode } from '../domain/onboarding';

/** El mensaje de un fallo de validación. El del esquema es un CÓDIGO; cualquier otro texto no se enseña. */
export function ValidationMessage({ code }: { code: string | undefined }) {
  const { t } = useTranslation(['onboarding']);
  if (!isValidationCode(code)) {
    return null;
  }
  return (
    <Text tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
      {t(`onboarding:validation.${code}`)}
    </Text>
  );
}

type FormFieldProps<T extends FieldValues> = Omit<
  InputProps,
  'value' | 'onChangeText' | 'error' | 'secureTextEntry'
> & {
  control: Control<T>;
  name: FieldPath<T>;
};

/** Un `Input` enlazado a un campo de react-hook-form, con el error de validación traducido. */
export function FormField<T extends FieldValues>({
  control,
  name,
  ...inputProps
}: FormFieldProps<T>) {
  const { t } = useTranslation(['onboarding']);

  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => {
        const code = fieldState.error?.message;
        return (
          <Input
            {...inputProps}
            value={typeof field.value === 'string' ? field.value : ''}
            onChangeText={field.onChange}
            error={isValidationCode(code) ? t(`onboarding:validation.${code}`) : undefined}
          />
        );
      }}
    />
  );
}
