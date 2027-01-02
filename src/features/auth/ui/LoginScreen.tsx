import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { useForm } from 'react-hook-form';

import { useTranslation } from '@/core/i18n';
import { LegalLink } from '@/features/legal';
import { Button } from '@/ui/primitives';

import { loginSchema, type LoginValues } from '../domain/credentials';
import { useSignIn } from '../hooks/use-auth-actions';
import { AuthLayout, FormError } from './AuthLayout';
import { FormInput } from './FormInput';

export function LoginScreen() {
  const { t } = useTranslation(['auth']);
  const router = useRouter();
  const signIn = useSignIn();
  const { control, handleSubmit } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const submit = handleSubmit(async (values) => {
    const result = await signIn.run(values);
    // Con la sesión abierta, la navegación (`AppNavigator`) saca de aquí; si falta verificar el correo, se lleva a hacerlo.
    if (!result.ok && result.error === 'email_not_confirmed') {
      router.push({ pathname: '/verify-code', params: { email: values.email.trim() } });
    }
  });

  return (
    <AuthLayout title={t('auth:login.title')} description={t('auth:login.description')}>
      <FormInput
        control={control}
        name="email"
        label={t('auth:fields.email')}
        testID="login-email"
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
        label={t('auth:fields.password')}
        testID="login-password"
        secret
        autoCapitalize="none"
        autoComplete="current-password"
        autoCorrect={false}
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
      />
      <FormError code={signIn.error} />
      <Button
        label={t('auth:login.submit')}
        testID="login-submit"
        onPress={() => void submit()}
        loading={signIn.pending}
        fullWidth
      />
      <Button
        variant="ghost"
        label={t('auth:login.forgot')}
        onPress={() => {
          router.push('/forgot-password');
        }}
      />
      <Button
        variant="secondary"
        label={t('auth:login.register')}
        onPress={() => {
          router.push('/register');
        }}
        fullWidth
      />
      <LegalLink page="support" />
    </AuthLayout>
  );
}
