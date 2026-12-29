import type { GalleryRepository, PublicGallery } from './gallery-repository';
import { escapeHtml } from './html';
import { type PagesFunctionContext, repositoryFor } from './pages';
import { fillTexts, type SiteTexts } from './site-texts';

export interface ShareMeta {
  title: string;
  description: string;
  image: string;
  /** Obrázek je hned v záhlaví stránky, prohlížeč ho má začít stahovat co nejdřív. */
  preload?: boolean;
}

export interface PageContent {
  share?: ShareMeta | null;
  /** Texty změněné v administraci. */
  texts?: SiteTexts;
}

export function galleryShareMeta(gallery: PublicGallery): ShareMeta {
  return {
    title: `${gallery.title} — Petr Karásek`,
    description: gallery.introduction || 'Fotografická série Petra Karáska.',
    image: gallery.cover.url,
  };
}

export function addShareMeta(html: string, meta: ShareMeta, address: string): string {
  const properties = {
    'og:type': 'website',
    'og:locale': 'cs_CZ',
    'og:site_name': 'Petr Karásek — Fotografie',
    'og:title': meta.title,
    'og:description': meta.description,
    'og:image': meta.image,
    'og:url': address,
  };
  const tags = Object.entries(properties).map(
    ([name, content]) =>
      `<meta property="${name}" content="${escapeHtml(content.trim())}" />`,
  );
  tags.push('<meta name="twitter:card" content="summary_large_image" />');
  if (meta.preload) {
    tags.push(`<link rel="preload" as="image" href="${escapeHtml(meta.image)}" />`);
  }
  return html
    .replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(meta.title)}</title>`)
    .replace('</head>', () => `${tags.join('\n')}\n</head>`);
}

/**
 * Doplní do stránky upravené texty a náhled pro sdílení. Sociální sítě nespouštějí
 * JavaScript a texty nesmí při načtení probliknout, obojí proto přijde už ze serveru.
 * Bez databáze se vrátí stránka tak, jak je.
 */
export async function servePage(
  context: PagesFunctionContext,
  describe: (repository: GalleryRepository, url: URL) => Promise<PageContent | null>,
): Promise<Response> {
  const url = new URL(context.request.url);
  const load = async () => {
    try {
      return await describe(repositoryFor(context.env), url);
    } catch (error) {
      console.error(error);
      return null;
    }
  };
  // Bez podmíněných hlaviček: 304 by patřila stránce bez doplněných údajů.
  const [page, content] = await Promise.all([
    context.env.ASSETS.fetch(new Request(url)),
    load(),
  ]);
  const { share, texts = {} } = content ?? {};
  if (!page.ok || (!share && Object.keys(texts).length === 0)) return page;
  const html = fillTexts(await page.text(), texts);
  return new Response(share ? addShareMeta(html, share, url.href) : html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=0, must-revalidate',
    },
  });
}
