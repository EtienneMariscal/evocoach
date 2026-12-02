import { zodResolver } from '@hookform/resolvers/zod';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { useForm } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { Button } from '@/ui/primitives';

import {
  OTP_LENGTH,
  PASSWORD_MIN_LENGTH,
  isValidEmail,
  resetPasswordSchema,
  type ResetPasswordValues,
} from '../domain/credentials';
import { useRequestPasswordReset, useResetPassword } from '../hooks/use-auth-actions';
import { AuthLayout, FormError } from './AuthLayout';
import { FormInput } from './FormInput';
import { ResendCodeButton } from './ResendCodeButton';

function ResetPasswordForm({ email }: { email: string }) {
  const { t } = useTranslation(['auth']);
  const reset = useResetPassword(email);
  const request = useRequestPasswordReset();
  const { control, handleSubmit } = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { code: '', password: '' },
  });

  // Al cambiar la contraseña la sesión ya está abierta y la navegación (`AppNavigator`) saca de esta pantalla.
  const submit = handleSubmit(async (values) => {
    await reset.run(values);
  });

  return (
    <AuthLayout
      title={t('auth:reset.title')}
      description={t('auth:reset.description', { email, length: OTP_LENGTH })}
    >
      {reset.verified ? null : (
        <FormInput
          control={control}
          name="code"
          label={t('auth:fields.code')}
          inputMode="numeric"
          keyboardType="number-pad"
          maxLength={OTP_LENGTH}
          autoComplete="one-time-code"
          textContentType="oneTimeCode"
          autoCorrect={false}
          returnKeyType="next"
        />
      )}
      <FormInput
        control={control}
        name="password"
        label={t('auth:fields.newPassword')}
        helper={t('auth:fields.passwordHint', { min: PASSWORD_MIN_LENGTH })}
        secret
        autoCapitalize="none"
        autoComplete="new-password"
        autoCorrect={false}
        textContentType="newPassword"
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
      />
      <FormError code={reset.error} />
      <Button
        label={t('auth:reset.submit')}
        onPress={() => void submit()}
        loading={reset.pending}
        fullWidth
      />
      {reset.verified ? null : (
        <ResendCodeButton
          resend={() => request.run(email)}
          pending={request.pending}
          error={request.error}
        />
      )}
    </AuthLayout>
  );
}

/** Elegir la contraseña nueva con el código de recuperación. El correo llega por parámetro de ruta. */
export function ResetPasswordScreen() {
  const { email } = useLocalSearchParams<{ email?: string }>();
  if (!isValidEmail(email)) {
    return <Redirect href="/login" />;
  }
  return <ResetPasswordForm email={email} />;
}
