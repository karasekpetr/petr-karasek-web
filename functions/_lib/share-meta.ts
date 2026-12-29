import type { GalleryRepository, PublicGallery } from './gallery-repository';
import { type PagesFunctionContext, repositoryFor } from './pages';

export interface ShareMeta {
  title: string;
  description: string;
  image: string;
  /** Obrázek je hned v záhlaví stránky, prohlížeč ho má začít stahovat co nejdřív. */
  preload?: boolean;
}

const escapeHtml = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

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
 * Doplní do stránky náhled pro sdílení. Sociální sítě nespouštějí JavaScript, musí ho
 * proto dostat už ze serveru. Bez databáze se vrátí stránka tak, jak je.
 */
export async function pageWithShareMeta(
  context: PagesFunctionContext,
  describe: (repository: GalleryRepository, url: URL) => Promise<ShareMeta | null>,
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
  const [page, meta] = await Promise.all([
    context.env.ASSETS.fetch(new Request(url)),
    load(),
  ]);
  if (!meta || !page.ok) return page;
  return new Response(addShareMeta(await page.text(), meta, url.href), {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=0, must-revalidate',
    },
  });
}
