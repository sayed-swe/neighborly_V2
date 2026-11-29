'use client';
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { api, parseError } from '@/lib/api';
import { password } from '@/lib/schemas';
import { Alert, Button, PasswordField } from '@/components/ui';
import AuthHeading from '@/components/AuthHeading';
import { errorText, useLang } from '@/lib/i18n';

const schema = z.object({ password, confirm: z.string() }).refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords don’t match' });

function ResetForm() {
  const token = useSearchParams().get('token');
  const router = useRouter();
  const { t, lang } = useLang();
  const [error, setError] = useState('');
  const { register, handleSubmit, watch, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(schema), mode: 'onTouched' });

  async function onSubmit({ password: pw }) {
    setError('');
    try {
      await api.post('/auth/reset-password', { token, password: pw });
      router.replace('/login?reset=1');
    } catch (err) {
      const e = parseError(err);
      setError(t(e.fields?.password ?? '') || errorText(lang, e));
    }
  }

  if (!token) {
    return (
      <>
        <AuthHeading title={t('Link is incomplete')}>{t('Open the reset link from your email again, or request a new one.')}</AuthHeading>
        <Link className="btn btn-primary btn-block" href="/forgot-password">{t('Request a new link')}</Link>
      </>
    );
  }
  return (
    <>
      <AuthHeading title={t('Choose a new password')}>{t('Signing in with the new password will sign you out everywhere else.')}</AuthHeading>
      {error && <Alert kind="error" actions={<Link className="link" href="/forgot-password">{t('Request a new link')}</Link>}>{error}</Alert>}
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="auth-fields">
        <PasswordField label={t('New password')} autoComplete="new-password" autoFocus showStrength value={watch('password')} error={errors.password?.message} {...register('password')} />
        <PasswordField label={t('Confirm new password')} autoComplete="new-password" value={watch('confirm')} error={errors.confirm?.message} {...register('confirm')} />
        <Button type="submit" className="btn btn-primary btn-lg btn-block" loading={isSubmitting}>{t('Update password')}</Button>
      </form>
    </>
  );
}

export default function ResetPasswordPage() {
  return <Suspense><ResetForm /></Suspense>;
}
