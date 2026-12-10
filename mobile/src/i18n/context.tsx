/** The app's screen language, chosen in Settings and kept on the phone (not a secret). */
import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import type { DocType } from '../models/types';
import { docTypeName, translate, type UiKey, type UiLang, type Vars } from './ui';

const KEY = 'billing.ui_lang';

interface I18n {
  lang: UiLang;
  setLang: (l: UiLang) => void;
  tr: (key: UiKey, vars?: Vars) => string;
  docName: (type: DocType) => string;
}

const I18nContext = createContext<I18n>({
  lang: 'en',
  setLang: () => undefined,
  tr: (key, vars) => translate('en', key, vars),
  docName: (type) => docTypeName(type, 'en'),
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<UiLang>('en');

  useEffect(() => {
    void SecureStore.getItemAsync(KEY)
      .then((v) => {
        if (v === 'hi' || v === 'gu' || v === 'en') setLangState(v);
      })
      .catch(() => undefined);
  }, []);

  const setLang = useCallback((l: UiLang) => {
    setLangState(l);
    void SecureStore.setItemAsync(KEY, l).catch(() => undefined);
  }, []);

  const value = useMemo<I18n>(
    () => ({
      lang,
      setLang,
      tr: (key, vars) => translate(lang, key, vars),
      docName: (type) => docTypeName(type, lang),
    }),
    [lang, setLang],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useT(): I18n {
  return useContext(I18nContext);
}
