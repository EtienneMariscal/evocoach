import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { useForm } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { LegalLink } from '@/features/legal';
import { Button } from '@/ui/primitives';

import { PASSWORD_MIN_LENGTH, registerSchema, type RegisterValues } from '../domain/credentials';
import { useSignUp } from '../hooks/use-auth-actions';
import { AuthLayout, FormError } from './AuthLayout';
import { FormInput } from './FormInput';

export function RegisterScreen() {
  const { t } = useTranslation(['auth']);
  const router = useRouter();
  const signUp = useSignUp();
  const { control, handleSubmit } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { email: '', password: '' },
  });

  const submit = handleSubmit(async (values) => {
    const result = await signUp.run(values);
    if (result.ok) {
      router.push({ pathname: '/verify-code', params: { email: values.email.trim() } });
    }
  });

  return (
    <AuthLayout title={t('auth:register.title')} description={t('auth:register.description')}>
      <FormInput
        control={control}
        name="email"
        testID="register-email"
        label={t('auth:fields.email')}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        autoCorrect={false}
        textContentType="emailAddress"
        returnKeyType="next"
      />
      <FormInput
        control={control}
        name="password"
        testID="register-password"
        label={t('auth:fields.password')}
        helper={t('auth:fields.passwordHint', { min: PASSWORD_MIN_LENGTH })}
        secret
        autoCapitalize="none"
        autoComplete="new-password"
        autoCorrect={false}
        textContentType="newPassword"
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
      />
      <FormError code={signUp.error} />
      <Button
        testID="register-submit"
        label={t('auth:register.submit')}
        onPress={() => void submit()}
        loading={signUp.pending}
        fullWidth
      />
      <LegalLink page="privacy" />
      <Button
        variant="ghost"
        label={t('auth:register.login')}
        onPress={() => {
          router.replace('/login');
        }}
      />
    </AuthLayout>
  );
}
