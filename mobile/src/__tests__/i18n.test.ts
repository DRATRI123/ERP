import { readFileSync } from 'fs';
import { join } from 'path';

import { allDocTypeNames, allEntries, docTypeName, translate } from '../i18n/ui';

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('app screen translations', () => {
  it('has English, Hindi and Gujarati for every entry, with the same placeholders', () => {
    for (const [key, [en, hi, gu]] of allEntries()) {
      for (const s of [en, hi, gu]) expect(s.trim().length).toBeGreaterThan(0);
      expect({ key, hi: placeholders(hi) }).toEqual({ key, hi: placeholders(en) });
      expect({ key, gu: placeholders(gu) }).toEqual({ key, gu: placeholders(en) });
      // Hindi uses Devanagari, Gujarati uses Gujarati script (or is a shared term like "GST", "PIN", "OK")
      if (/[a-z]{4,}/.test(en.replace(/\{\w+\}/g, '')) && !/^[A-Z0-9 /.()₹%+-]+$/.test(hi)) {
        expect({ key, hi: /[ऀ-ॿ]/.test(hi) }).toEqual({ key, hi: true });
        expect({ key, gu: /[઀-૿]/.test(gu) }).toEqual({ key, gu: true });
      }
    }
  });

  it('fills placeholders and leaves unknown ones visible', () => {
    expect(translate('en', 'money.dueAmount', { amount: '₹5.00' })).toBe('Due ₹5.00');
    expect(translate('gu', 'money.dueAmount', { amount: '₹5.00' })).toBe('બાકી ₹5.00');
    expect(translate('hi', 'lock.tooMany', { seconds: 30 })).toContain('30');
    expect(translate('en', 'money.dueAmount')).toBe('Due {amount}');
  });

  it('names every document type in all three languages', () => {
    for (const [type, names] of allDocTypeNames()) {
      expect(names.every((n) => n.length > 0)).toBe(true);
      expect(docTypeName(type, 'gu')).toBe(names[2]);
    }
    expect(allDocTypeNames()).toHaveLength(9);
  });

  it('keeps hard-coded English labels out of the translated screens', () => {
    const files = [
      'app/(tabs)/_layout.tsx',
      'screens/HomeScreen.tsx',
      'screens/BillingScreen.tsx',
      'screens/BillEditor.tsx',
      'screens/DocumentScreen.tsx',
      'screens/ProductsScreen.tsx',
      'screens/LockScreen.tsx',
      'screens/SettingsScreen.tsx',
    ];
    // the bill editor's pickers (SearchModal and below) are not translated yet
    const cutAt: Record<string, string> = { 'screens/BillEditor.tsx': 'function useSearch' };
    for (const f of files) {
      let src = readFileSync(join(__dirname, '..', f), 'utf8');
      if (cutAt[f]) src = src.slice(0, src.indexOf(cutAt[f]));
      const found = [
        ...src.matchAll(/\b(title|label|placeholder|subtitle|hint|message|action|confirmLabel|accessibilityLabel)="[A-Z][a-z][^"]*"/g),
        ...src.matchAll(/>\s*[A-Z][a-z]+(?: [a-z]+)+[.…]?\s*</g),
      ].map((m) => m[0]);
      expect({ f, found }).toEqual({ f, found: [] });
    }
  });
});
