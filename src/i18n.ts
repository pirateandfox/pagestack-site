// Pages and globals in the site's languages, and the words that are in the code itself.
import { createI18n } from '@pirateandfox/pagestack/i18n';
import { locales } from './locales.mjs';
import de from './words/de.json';
import es from './words/es.json';
import fr from './words/fr.json';
import ptBR from './words/pt-BR.json';
import ja from './words/ja.json';

export const i18n = createI18n({
  locales,
  pages: import.meta.glob('./content/pages/**/*.json', { eager: true }),
  translations: import.meta.glob('./content/i18n/**/*.json', { eager: true }),
});

// Words by language, keyed by the English. `page` is used by the components; `client` is handed to the
// scripts in the browser (lib/client-words.ts). Anything missing shows in English.
type Words = { page: Record<string, string>; client: Record<string, string> };
const words: Record<string, Words> = { de, es, fr, 'pt-BR': ptBR, ja };
export const clientWords = (locale: string) => words[locale]?.client;

/** The page's language, set by SectionPage. English anywhere else (/blocks, for example). */
export const localeOf = (locals: object): string => (locals as { lang?: string }).lang ?? locales.default;
/** `const t = translator(Astro.locals)`, then t('Copy'). */
export const translator = (locals: object) => {
  const own = words[localeOf(locals)]?.page;
  return (english: string): string => own?.[english] || english;
};
