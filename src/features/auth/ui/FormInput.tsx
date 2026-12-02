import { useState } from 'react';
import { Controller, type Control, type FieldPath, type FieldValues } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { Box, Button, Input, type InputProps } from '@/ui/primitives';

import { isValidationCode } from '../domain/credentials';

type FormInputProps<T extends FieldValues> = Omit<
  InputProps,
  'value' | 'onChangeText' | 'error' | 'secureTextEntry'
> & {
  control: Control<T>;
  name: FieldPath<T>;
  /** Campo de contraseña: oculta lo escrito y ofrece mostrarlo (sin ver lo que se teclea es fácil equivocarse). */
  secret?: boolean;
};

/**
 * Un `Input` enlazado a un campo de react-hook-form. El mensaje de error del esquema es un código de validación
 * (`auth:validation.<código>`) que aquí se traduce; cualquier otro texto no se enseña.
 */
export function FormInput<T extends FieldValues>({
  control,
  name,
  secret = false,
  ...inputProps
}: FormInputProps<T>) {
  const { t } = useTranslation(['auth']);
  const [visible, setVisible] = useState(false);

  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => {
        const code = fieldState.error?.message;
        return (
          <Box>
            <Input
              {...inputProps}
              value={typeof field.value === 'string' ? field.value : ''}
              onChangeText={field.onChange}
              secureTextEntry={secret && !visible}
              error={isValidationCode(code) ? t(`auth:validation.${code}`) : undefined}
            />
            {secret ? (
              <Button
                variant="ghost"
                label={visible ? t('auth:fields.hidePassword') : t('auth:fields.showPassword')}
                onPress={() => {
                  setVisible((current) => !current);
                }}
              />
            ) : null}
          </Box>
        );
      }}
    />
  );
}
