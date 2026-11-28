'use client';
import { createContext, createElement, Fragment, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import bnMain from './i18n.bn';
import bnAuth from './i18n.bn.auth';

/* English is the source language: t('Settings') returns the Bangla entry when the
   language is Bangla and one exists, otherwise the English text unchanged. So a screen
   can be translated piece by piece and never shows a missing key.
   Placeholders: t('{n} km away', { n: 2 }). */

export const LANG_KEY = 'nb_lang';
export const LANGUAGES = [['en', 'English'], ['bn', 'বাংলা']];
const DICTS = { bn: { ...bnAuth, ...bnMain } };

const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s);
const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
/** Western → Bangla digits (used for counts and distances in Bangla). */
export const bnDigits = (v) => String(v).replace(/\d/g, (d) => BN_DIGITS[d]);

export function translate(lang, text, vars) {
  const hit = DICTS[lang]?.[text];
  if (!hit) return fill(text, vars);
  if (!vars) return hit;
  const local = Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, typeof v === 'number' ? bnDigits(v) : v]));
  return fill(hit, local);
}

/** Like translate(), but placeholders may be React elements: tx('Sent to {email}', { email: <strong>…</strong> }). */
export function translateNodes(lang, text, vars) {
  const s = DICTS[lang]?.[text] ?? text;
  return s.split(/(\{\w+\})/).map((part, i) => {
    const k = /^\{(\w+)\}$/.exec(part)?.[1];
    const v = k && vars && k in vars ? vars[k] : part;
    return createElement(Fragment, { key: i }, typeof v === 'number' && lang === 'bn' ? bnDigits(v) : v);
  });
}

/** API error → text in the current language (the lockout message carries its own minute count). */
export function errorText(lang, e) {
  if (!e) return '';
  if (e.code === 'ACCOUNT_LOCKED' && e.minutes) return translate(lang, 'Too many failed attempts. Try again in {n} minutes, or reset your password.', { n: e.minutes });
  return translate(lang, e.message);
}

const LangContext = createContext({ lang: 'en', setLang: () => {}, t: (s, v) => fill(s, v), tx: (s, v) => translateNodes('en', s, v) });

function readLang() {
  try { return localStorage.getItem(LANG_KEY) === 'bn' ? 'bn' : 'en'; } catch { return 'en'; }
}

export function LanguageProvider({ children }) {
  const [lang, setLangState] = useState('en');
  useEffect(() => setLangState(readLang()), []); // localStorage is only readable after mount
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  const setLang = useCallback((l) => {
    setLangState(l);
    try { if (l === 'en') localStorage.removeItem(LANG_KEY); else localStorage.setItem(LANG_KEY, l); } catch { /* private mode */ }
  }, []);
  const t = useCallback((text, vars) => translate(lang, text, vars), [lang]);
  const tx = useCallback((text, vars) => translateNodes(lang, text, vars), [lang]);
  const value = useMemo(() => ({ lang, setLang, t, tx }), [lang, setLang, t, tx]);
  return createElement(LangContext.Provider, { value }, children);
}

export const useLang = () => useContext(LangContext);
export const useT = () => useContext(LangContext).t;
