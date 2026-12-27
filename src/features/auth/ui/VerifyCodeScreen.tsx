import { zodResolver } from '@hookform/resolvers/zod';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useForm } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { Button } from '@/ui/primitives';

import {
  OTP_MAX_LENGTH,
  isValidEmail,
  verifyCodeSchema,
  type VerifyCodeValues,
} from '../domain/credentials';
import { useResendSignupCode, useVerifySignupCode } from '../hooks/use-auth-actions';
import { AuthLayout, FormError } from './AuthLayout';
import { FormInput } from './FormInput';
import { ResendCodeButton } from './ResendCodeButton';

function VerifyCodeForm({ email }: { email: string }) {
  const { t } = useTranslation(['auth']);
  const router = useRouter();
  const verify = useVerifySignupCode(email);
  const resend = useResendSignupCode(email);
  const { control, handleSubmit } = useForm<VerifyCodeValues>({
    resolver: zodResolver(verifyCodeSchema),
    defaultValues: { code: '' },
  });

  // Con el código bueno Supabase abre la sesión y la navegación (`AppNavigator`) saca de esta pantalla.
  const submit = handleSubmit(async (values) => {
    await verify.run(values.code);
  });

  return (
    <AuthLayout
      title={t('auth:verify.title')}
      description={t('auth:verify.description', { email })}
    >
      <FormInput
        control={control}
        name="code"
        testID="verify-code"
        label={t('auth:fields.code')}
        inputMode="numeric"
        keyboardType="number-pad"
        maxLength={OTP_MAX_LENGTH}
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        autoCorrect={false}
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
      />
      <FormError code={verify.error} />
      <Button
        testID="verify-submit"
        label={t('auth:verify.submit')}
        onPress={() => void submit()}
        loading={verify.pending}
        fullWidth
      />
      <ResendCodeButton resend={resend.run} pending={resend.pending} error={resend.error} />
      <Button
        variant="ghost"
        label={t('auth:verify.changeEmail')}
        onPress={() => {
          router.back();
        }}
      />
    </AuthLayout>
  );
}

/** Verificar el correo de una cuenta nueva con el código numérico recibido. El correo llega por parámetro de ruta. */
export function VerifyCodeScreen() {
  const { email } = useLocalSearchParams<{ email?: string }>();
  if (!isValidEmail(email)) {
    return <Redirect href="/login" />;
  }
  return <VerifyCodeForm email={email} />;
}
