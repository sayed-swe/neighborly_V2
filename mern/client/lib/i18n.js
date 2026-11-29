'use client';
import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import bn from './i18n.bn';

/* English is the source language: t('Settings') returns the Bangla entry when the
   language is Bangla and one exists, otherwise the English text unchanged. So a screen
   can be translated piece by piece and never shows a missing key.
   Placeholders: t('{n} km away', { n: 2 }). */

export const LANG_KEY = 'nb_lang';
export const LANGUAGES = [['en', 'English'], ['bn', 'বাংলা']];
const DICTS = { bn };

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

const LangContext = createContext({ lang: 'en', setLang: () => {}, t: (s, v) => fill(s, v) });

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
  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);
  return createElement(LangContext.Provider, { value }, children);
}

export const useLang = () => useContext(LangContext);
export const useT = () => useContext(LangContext).t;
