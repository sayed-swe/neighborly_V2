'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { MailCheck } from 'lucide-react';
import { api, parseError } from '@/lib/api';
import { email } from '@/lib/schemas';
import { Alert, Button, Field } from '@/components/ui';
import AuthHeading from '@/components/AuthHeading';
import { errorText, useLang } from '@/lib/i18n';

export default function ForgotPasswordPage() {
  const { t, tx, lang } = useLang();
  const [sent, setSent] = useState(null);
  const [error, setError] = useState('');
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm({ resolver: zodResolver(z.object({ email })) });

  async function onSubmit(values) {
    setError('');
    try {
      await api.post('/auth/forgot-password', values);
      setSent(values.email);
    } catch (err) {
      setError(errorText(lang, parseError(err)));
    }
  }

  if (sent) {
    return (
      <div className="auth-state">
        <span className="auth-state-ico"><MailCheck size={30} /></span>
        <AuthHeading title={t('Check your email')}>{tx('If an account exists for {email}, a reset link is on its way. It works once and expires in an hour.', { email: <strong className="text-ink">{sent}</strong> })}</AuthHeading>
        <p className="auth-switch"><Link className="link" href="/login">{t('Back to sign in')}</Link></p>
      </div>
    );
  }
  return (
    <>
      <AuthHeading title={t('Reset your password')}>{t('Enter your account email and we’ll send you a secure link.')}</AuthHeading>
      {error && <Alert kind="error">{error}</Alert>}
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="auth-fields">
        <Field label={t('Email')} type="email" autoComplete="email" autoFocus placeholder="you@example.com" error={errors.email?.message} {...register('email')} />
        <Button type="submit" className="btn btn-primary btn-lg btn-block" loading={isSubmitting}>{t('Send reset link')}</Button>
      </form>
      <p className="auth-switch">{t('Remembered it?')} <Link href="/login" className="link">{t('Sign in')}</Link></p>
    </>
  );
}
