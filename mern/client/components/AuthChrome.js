'use client';
import { BadgeCheck, EyeOff, MapPin } from 'lucide-react';
import { LANGUAGES, useLang } from '@/lib/i18n';

/** English | বাংলা switch for signed-out pages (signed-in people use Settings → Appearance). */
export function AuthLanguageSwitch() {
  const { lang, setLang, t } = useLang();
  return (
    <div className="seg seg-sm auth-lang" role="radiogroup" aria-label={t('Language')}>
      {LANGUAGES.map(([v, l]) => (
        <button key={v} type="button" role="radio" lang={v} aria-checked={lang === v} className={lang === v ? 'is-active' : ''} onClick={() => setLang(v)}>{l}</button>
      ))}
    </div>
  );
}

export function AuthFoot() {
  const { t } = useLang();
  return <p className="auth-foot tiny muted">{t('Protected by account lockout, rate limiting and encrypted sessions.')}</p>;
}

export function AuthAside() {
  const { t } = useLang();
  return (
    <aside className="auth-aside" aria-hidden="true">
      <div className="auth-aside-rings" />
      <div className="auth-aside-inner">
        <blockquote>{t('The water-cut notice, the lost cat, the electrician everyone trusts. Everything your street knows, in one place.')}</blockquote>
        <p className="auth-aside-by">{t('Why we’re building Neighborly')}</p>
        <ul>
          <li><BadgeCheck size={18} /> {t('Verified neighbours only')}</li>
          <li><EyeOff size={18} /> {t('Your exact address is never shown')}</li>
          <li><MapPin size={18} /> {t('Your community: everything within 10 km of home')}</li>
        </ul>
      </div>
    </aside>
  );
}
