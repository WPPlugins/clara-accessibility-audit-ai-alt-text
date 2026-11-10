/**
 * Translations for the admin app.
 *
 * Kept on react-i18next, the same library and the same `en.json` shape the
 * Shopify app uses, so the ported pages' `t('Pricing')` keys resolve unchanged
 * and the products can share a locale file.
 *
 * WordPress's own translation system covers the PHP side; this covers the
 * bundle, which WordPress's `.po` files cannot reach.
 */

import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

import en from './locales/en.json';

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    fallbackLng: 'en',
    debug: false,
    interpolation: { escapeValue: false },
    resources: {
      en: { translation: en },
    },
  });

export default i18n;
