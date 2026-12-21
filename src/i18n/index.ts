import { en } from './locales/en';
import { ko } from './locales/ko';

export type UiLang = 'en' | 'ko';
export type Dict = typeof en;

const DICTS: Record<UiLang, Dict> = { en, ko };

export function detectInitialLang(): UiLang {
  if (typeof window === 'undefined') return 'en';
  const param = new URLSearchParams(window.location.search).get('lang');
  if (param === 'ko' || param === 'en') return param;
  try {
    const saved = window.localStorage.getItem('subdrop_lang');
    if (saved === 'ko' || saved === 'en') return saved;
  } catch {}
  return navigator.language?.toLowerCase().startsWith('ko') ? 'ko' : 'en';
}

export function getDict(lang: UiLang): Dict {
  return DICTS[lang] || en;
}

export function persistLang(lang: UiLang) {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang;
  }
  try {
    window.localStorage.setItem('subdrop_lang', lang);
  } catch {}
}
