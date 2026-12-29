import { escapeHtml } from './html';

interface TextRule {
  /** Znění přímo ve stránce; platí, dokud ho správce nezmění. */
  original: string;
  /** Nadpisy mají krátké řádky, delší by se nevešly do návrhu stránky. */
  max: number;
  /** Text z více odstavců oddělených prázdným řádkem. */
  paragraphs?: true;
}

/** Texty, které lze měnit v administraci. Ve stránce je označuje atribut data-text. */
export const SITE_TEXTS = {
  'about-title-1': { original: 'Dívám se.', max: 14 },
  'about-title-2': { original: 'Čekám.', max: 14 },
  'about-title-3': { original: 'Fotografuji.', max: 14 },
  'about-lead': {
    original:
      'Jmenuji se Petr Karásek. Fotografie je pro mě způsob, jak zpomalit a všimnout si věcí, kolem kterých bych jinak prošel.',
    max: 400,
  },
  'about-body': {
    original:
      'Nejčastěji hledám přirozené světlo, klidnou krajinu a nenápadné okamžiky. Nejde mi jen o popis místa, ale o atmosféru, která v něm na chvíli vznikne.\n\nToto portfolio je průběžný výběr fotografických sérií. Nové galerie budou přibývat spolu s dalšími cestami a setkáními.',
    max: 4000,
    paragraphs: true,
  },
  'home-title-1': { original: 'Světlo.', max: 10 },
  'home-title-2': { original: 'Příběhy.', max: 10 },
  'home-title-3': { original: 'Okamžiky.', max: 10 },
  'home-lead': {
    original: 'Fotografie krajiny, setkání a tichých míst mezi nimi.',
    max: 70,
  },
  'home-galleries': {
    original:
      'Každá galerie je malou cestou — vyberte si podle nálady, světla nebo místa.',
    max: 160,
  },
} satisfies Record<string, TextRule>;

export type SiteTextKey = keyof typeof SITE_TEXTS;
/** Jen texty, které se liší od původních. */
export type SiteTexts = Partial<Record<SiteTextKey, string>>;

const rules: Record<SiteTextKey, TextRule> = SITE_TEXTS;
const keys = Object.keys(SITE_TEXTS) as SiteTextKey[];

export const isSiteTextKey = (key: string): key is SiteTextKey =>
  Object.hasOwn(SITE_TEXTS, key);

export const textRule = (key: SiteTextKey): TextRule => rules[key];

/** Podoba pro formulář v administraci. */
export function editableTexts(saved: SiteTexts) {
  return Object.fromEntries(
    keys.map((key) => {
      const { original, max } = rules[key];
      return [key, { value: saved[key] ?? original, original, max }];
    }),
  );
}

function textHtml(key: SiteTextKey, value: string): string {
  if (!rules[key].paragraphs) return escapeHtml(value);
  return value
    .split(/\n\s*\n/)
    .map((paragraph) => `<p>${escapeHtml(paragraph).replaceAll('\n', '<br />')}</p>`)
    .join('\n');
}

/** Vloží změněné texty do stránky. */
export function fillTexts(html: string, texts: SiteTexts): string {
  let result = html;
  for (const key of keys) {
    const value = texts[key];
    if (value === undefined) continue;
    const place = new RegExp(
      `(<(\\w+)[^>]*\\sdata-text="${key}"[^>]*>)[\\s\\S]*?(</\\2\\s*>)`,
    );
    result = result.replace(
      place,
      (_match, start: string, _tag: string, end: string) =>
        `${start}${textHtml(key, value)}${end}`,
    );
  }
  return result;
}
