'use client';
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, Building2, Check, Home, KeyRound, Store, Wrench } from 'lucide-react';
import { api, parseError } from '@/lib/api';
import { applyFieldErrors } from '@/lib/useApplyFieldErrors';
import { email, name, password, SERVICE_CATEGORIES } from '@/lib/schemas';
import { Alert, Button, Field, PasswordField } from '@/components/ui';
import AuthHeading from '@/components/AuthHeading';
import { errorText, useLang } from '@/lib/i18n';

/* Create account:
   1. Resident or Service Provider. Residents continue on the Resident Registration page (/join).
   2. Service Provider: Caretaker, Building owner (Admin of their building) or Local business.
   3. The form for that choice. Roles are only ever these; admin and moderator are granted by an admin. */

const schema = z
  .object({
    role: z.enum(['caretaker', 'owner', 'provider']),
    name,
    email,
    password,
    confirm: z.string(),
    buildingName: z.string().trim().optional(),
    buildingAddress: z.string().trim().optional(),
    businessName: z.string().trim().optional(),
    serviceCategory: z.string().optional(),
    acceptTerms: z.literal(true, { error: 'Please accept the community guidelines' }),
  })
  .superRefine((v, ctx) => {
    const need = (path, message) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (v.confirm !== v.password) need('confirm', 'Passwords don’t match');
    if (v.role === 'owner') {
      if (!v.buildingName || v.buildingName.length < 2) need('buildingName', 'Enter the building or apartment name');
      if (!v.buildingAddress || v.buildingAddress.length < 5) need('buildingAddress', 'Enter the building’s full address');
    }
    if (v.role === 'provider') {
      if (!v.businessName || v.businessName.length < 2) need('businessName', 'Enter your business or trade name');
      if (!v.serviceCategory) need('serviceCategory', 'Pick what you do');
    }
  });

const ACCOUNT_TYPES = [
  { id: 'resident', icon: Home, title: 'Resident', body: 'You live in a building or neighbourhood. Your building’s owner verifies you before you see its private space.' },
  { id: 'service', icon: Wrench, title: 'Service Provider', body: 'You look after or own a building, or you offer a local service.' },
];
const PROVIDER_TYPES = [
  { id: 'caretaker', icon: KeyRound, title: 'Caretaker', body: 'You look after a building. Its owner adds you, then you can verify residents and post notices for that building.' },
  { id: 'owner', icon: Building2, title: 'Property / Building Owner (Admin)', body: 'You own a building and manage who can join it. A Neighborly admin confirms your building first.' },
  { id: 'provider', icon: Store, title: 'Local business or service', body: 'Electrician, tutor, caterer and more: list your services and collect neighbour reviews.' },
];
const ROLE_TITLE = { caretaker: 'Caretaker account', owner: 'Building owner account', provider: 'Local business account' };

function RoleCards({ label, options, value, onPick }) {
  const { t } = useLang();
  return (
    <div className="role-pick" role="radiogroup" aria-label={t(label)}>
      {options.map(({ id, icon: Icon, title, body }) => (
        <button key={id} type="button" role="radio" aria-checked={value === id} className="role-option" onClick={() => onPick(id)}>
          <span className="role-option-ico"><Icon size={22} /></span>
          <span><strong>{t(title)}</strong><span className="small muted">{t(body)}</span></span>
          <span className="role-option-check" aria-hidden="true">{value === id && <Check size={14} />}</span>
        </button>
      ))}
    </div>
  );
}

function RegisterForm() {
  const router = useRouter();
  const params = useSearchParams();
  const { t, lang } = useLang();
  const preset = params.get('role');
  const presetRole = ['caretaker', 'owner', 'provider'].includes(preset) ? preset : null;
  const [kind, setKind] = useState(presetRole ? 'service' : preset === 'resident' ? 'resident' : null);
  const [step, setStep] = useState(presetRole ? 3 : 1);
  const [serverError, setServerError] = useState('');
  const { register, handleSubmit, watch, setValue, setError, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(schema),
    mode: 'onTouched',
    defaultValues: { role: presetRole ?? 'caretaker', acceptTerms: false },
  });
  const role = watch('role');

  async function onSubmit(values) {
    setServerError('');
    // Only the fields that belong to the chosen role are sent
    const body = { name: values.name, email: values.email, password: values.password, role: values.role, acceptTerms: values.acceptTerms, lang };
    if (values.role === 'owner') Object.assign(body, { buildingName: values.buildingName, buildingAddress: values.buildingAddress });
    if (values.role === 'provider') Object.assign(body, { businessName: values.businessName, serviceCategory: values.serviceCategory });
    try {
      await api.post('/auth/register', body);
      router.push(`/check-email?email=${encodeURIComponent(values.email)}`);
    } catch (err) {
      const e = parseError(err);
      if (!applyFieldErrors(e.fields, setError, ['name', 'email', 'password', 'buildingName', 'buildingAddress', 'businessName', 'serviceCategory', 'acceptTerms'])) setServerError(errorText(lang, e));
    }
  }

  if (step === 1) {
    return (
      <>
        <AuthHeading title={t('Create your account')}>{t('First, how will you use Neighborly?')}</AuthHeading>
        <RoleCards label="Account type" options={ACCOUNT_TYPES} value={kind} onPick={setKind} />
        <p className="tiny muted" style={{ marginTop: 12 }}>{t('Platform moderator and admin roles are assigned by the Neighborly team, not chosen at sign-up.')}</p>
        <Button type="button" className="btn btn-primary btn-lg btn-block" style={{ marginTop: 20 }} disabled={!kind}
          onClick={() => (kind === 'resident' ? router.push('/join') : setStep(2))}>{t('Continue')}</Button>
        <p className="auth-switch">{t('Already a member?')} <Link href="/login" className="link">{t('Sign in')}</Link></p>
      </>
    );
  }

  if (step === 2) {
    return (
      <>
        <button type="button" className="btn btn-ghost btn-sm auth-back" onClick={() => setStep(1)}><ArrowLeft size={16} /> {t('Account type')}</button>
        <AuthHeading title={t('Service Provider')}>{t('Which describes you?')}</AuthHeading>
        <RoleCards label="Service provider type" options={PROVIDER_TYPES} value={role} onPick={(id) => setValue('role', id)} />
        <Button type="button" className="btn btn-primary btn-lg btn-block" style={{ marginTop: 20 }} onClick={() => setStep(3)}>{t('Continue')}</Button>
      </>
    );
  }

  return (
    <>
      <button type="button" className="btn btn-ghost btn-sm auth-back" onClick={() => setStep(2)}><ArrowLeft size={16} /> {t(ROLE_TITLE[role])}</button>
      <AuthHeading title={t('Create your account')}>{t('We’ll email you a link to confirm it’s really you.')}</AuthHeading>
      {role === 'owner' && <Alert kind="info">{t('A Neighborly admin confirms your building before you can verify residents. You manage only this building, not the whole platform.')}</Alert>}
      {role === 'caretaker' && <Alert kind="info">{t('After you sign up, ask the building’s owner to add you as its caretaker using this email address.')}</Alert>}
      {serverError && <Alert kind="error">{serverError}</Alert>}
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="auth-fields">
        <Field label={t('Full name')} autoComplete="name" placeholder={t('e.g. Nusrat Jahan')} error={errors.name?.message} {...register('name')} />
        <Field label={t('Email address')} type="email" autoComplete="email" inputMode="email" placeholder="you@example.com" error={errors.email?.message} {...register('email')} />
        <PasswordField label={t('Password')} autoComplete="new-password" showStrength value={watch('password')} error={errors.password?.message} {...register('password')} />
        <PasswordField label={t('Confirm password')} autoComplete="new-password" value={watch('confirm')} error={errors.confirm?.message} {...register('confirm')} />
        {role === 'owner' && (
          <>
            <Field label={t('Building or apartment name')} placeholder={t('e.g. Lake View Apartments')} error={errors.buildingName?.message} {...register('buildingName')} />
            <Field label={t('Building address')} autoComplete="street-address" placeholder={t('House, road, area, city')} error={errors.buildingAddress?.message} {...register('buildingAddress')} />
          </>
        )}
        {role === 'provider' && (
          <div className="field-row">
            <Field label={t('Business or trade name')} placeholder={t('e.g. Rafiq Plumbing')} error={errors.businessName?.message} {...register('businessName')} />
            <Field as="select" label={t('What you do')} error={errors.serviceCategory?.message} defaultValue="" {...register('serviceCategory')}>
              <option value="" disabled>{t('Choose…')}</option>
              {SERVICE_CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </Field>
          </div>
        )}
        <div className="field">
          <label className="check">
            <input type="checkbox" {...register('acceptTerms')} aria-invalid={errors.acceptTerms ? 'true' : undefined} />
            <span>{t('I’ll be kind, keep posts local and honest, and follow the community guidelines.')}</span>
          </label>
          {errors.acceptTerms && <p className="field-error" role="alert">{t(errors.acceptTerms.message)}</p>}
        </div>
        <Button type="submit" className="btn btn-primary btn-lg btn-block" loading={isSubmitting}>{t('Create account')}</Button>
      </form>
      <p className="auth-switch">{t('Already a member?')} <Link href="/login" className="link">{t('Sign in')}</Link></p>
    </>
  );
}

export default function RegisterPage() {
  return <Suspense><RegisterForm /></Suspense>;
}
