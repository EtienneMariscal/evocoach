import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { useForm } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { Button } from '@/ui/primitives';

import { emailOnlySchema, type EmailOnlyValues } from '../domain/credentials';
import { useRequestPasswordReset } from '../hooks/use-auth-actions';
import { AuthLayout, FormError } from './AuthLayout';
import { FormInput } from './FormInput';

export function ForgotPasswordScreen() {
  const { t } = useTranslation(['auth']);
  const router = useRouter();
  const request = useRequestPasswordReset();
  const { control, handleSubmit } = useForm<EmailOnlyValues>({
    resolver: zodResolver(emailOnlySchema),
    defaultValues: { email: '' },
  });

  // El servidor responde igual exista o no la cuenta, así que «bien» siempre lleva a la pantalla del código.
  const submit = handleSubmit(async (values) => {
    const result = await request.run(values.email);
    if (result.ok) {
      router.push({ pathname: '/reset-password', params: { email: values.email.trim() } });
    }
  });

  return (
    <AuthLayout title={t('auth:forgot.title')} description={t('auth:forgot.description')}>
      <FormInput
        control={control}
        name="email"
        label={t('auth:fields.email')}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        autoCorrect={false}
        textContentType="emailAddress"
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
      />
      <FormError code={request.error} />
      <Button
        label={t('auth:forgot.submit')}
        onPress={() => void submit()}
        loading={request.pending}
        fullWidth
      />
      <Button
        variant="ghost"
        label={t('auth:forgot.back')}
        onPress={() => {
          router.back();
        }}
      />
    </AuthLayout>
  );
}
