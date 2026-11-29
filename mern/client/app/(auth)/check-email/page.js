'use client';
import { Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { MailCheck } from 'lucide-react';
import AuthHeading from '@/components/AuthHeading';
import ResendVerification from '@/components/ResendVerification';
import { useLang } from '@/lib/i18n';

function CheckEmail() {
  const email = useSearchParams().get('email') ?? '';
  const { t, tx } = useLang();
  return (
    <div className="auth-state">
      <span className="auth-state-ico"><MailCheck size={30} /></span>
      <AuthHeading title={t('Check your inbox')}>
        {tx('We sent a confirmation link to {email}. It expires in 24 hours.', { email: email ? <strong className="text-ink">{email}</strong> : t('your email') })}
      </AuthHeading>
      <ol className="auth-tips small">
        <li>{tx('Open the email from Neighborly and tap {button}.', { button: <strong>{t('Confirm email')}</strong> })}</li>
        <li>{t('You’ll be signed in and asked to set your home area.')}</li>
        <li>{t('Can’t find it? Check spam or promotions.')}</li>
      </ol>
      <p className="small"><ResendVerification email={email} /></p>
      <p className="auth-switch">{t('Wrong address?')} <Link className="link" href="/register">{t('Start again')}</Link></p>
    </div>
  );
}

export default function CheckEmailPage() {
  return <Suspense><CheckEmail /></Suspense>;
}
