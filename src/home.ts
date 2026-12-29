import { formatPhotoCount } from './format';
import {
  type PublicGallery,
  type PublicPhoto,
  parsePublicGalleries,
} from './gallery-types';
import { mountJustifiedGrid } from './justified-grid';
import './styles.css';

type RequestFunction = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

function renderNavigationMessage(
  root: Document,
  message: string,
  role: 'status' | 'alert',
): void {
  const container = root.querySelector<HTMLElement>('[data-gallery-navigation]');
  if (!container) return;
  const paragraph = root.createElement('p');
  paragraph.className = `page-message page-message--${role}`;
  paragraph.setAttribute('role', role);
  paragraph.textContent = message;
  container.replaceChildren(paragraph);
}

/**
 * Karta má jen mírně jiný poměr stran než fotografie. Na úzkou by se nevešel název,
 * z panoramatu by zbyl proužek.
 */
function cardRatio({ width, height }: PublicPhoto): number {
  return Math.min(2, Math.max(1, width / height));
}

/** Úvodní fotka první galerie v záhlaví; dokud se nenačte, zůstává původní vzhled. */
export function renderHeroPhoto(root: Document, items: PublicGallery[]): void {
  const image = root.querySelector<HTMLImageElement>('[data-hero-photo]');
  if (!image || items.length === 0) return;
  image.onload = () => {
    image.hidden = false;
    image.closest('.home-hero')?.classList.add('home-hero--photo');
  };
  image.src = items[0].cover.url;
}

export function renderGalleryNavigation(root: Document, items: PublicGallery[]): void {
  const container = root.querySelector<HTMLElement>('[data-gallery-navigation]');
  if (!container) return;

  if (items.length === 0) {
    renderNavigationMessage(root, 'První galerie tu budou už brzy.', 'status');
    return;
  }

  const fragment = root.createDocumentFragment();
  for (const gallery of items) {
    const link = root.createElement('a');
    link.className = 'gallery-card';
    link.dataset.galleryCard = '';
    link.dataset.layoutId = gallery.folderKey;
    link.dataset.width = String(cardRatio(gallery.cover));
    link.dataset.height = '1';
    link.href = `/gallery?slug=${encodeURIComponent(gallery.folderKey)}`;

    const image = root.createElement('img');
    image.src = gallery.cover.thumbUrl;
    image.width = gallery.cover.width;
    image.height = gallery.cover.height;
    image.alt = gallery.cover.alt;
    image.loading = 'lazy';

    const shade = root.createElement('span');
    shade.className = 'gallery-card__shade';
    shade.setAttribute('aria-hidden', 'true');

    const content = root.createElement('span');
    content.className = 'gallery-card__content';
    const text = root.createElement('span');
    const title = root.createElement('strong');
    title.textContent = gallery.title;
    const count = root.createElement('small');
    count.textContent = formatPhotoCount(gallery.photos.length);
    text.append(title, count);
    const arrow = root.createElement('span');
    arrow.className = 'gallery-card__arrow';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '↗';
    content.append(text, arrow);
    link.append(image, shade, content);
    fragment.append(link);
  }
  container.replaceChildren(fragment);
}

export async function loadHomePage(
  root: Document,
  request: RequestFunction = fetch,
): Promise<PublicGallery[] | null> {
  renderNavigationMessage(root, 'Načítám galerie…', 'status');
  try {
    const response = await request('/api/public/galleries');
    if (!response.ok) throw new Error(`API odpovědělo stavem ${response.status}.`);
    const galleries = parsePublicGalleries(await response.json());
    renderGalleryNavigation(root, galleries);
    return galleries;
  } catch {
    renderNavigationMessage(
      root,
      'Galerie se nepodařilo načíst. Zkuste stránku obnovit.',
      'alert',
    );
    return null;
  }
}

async function startHomePage(): Promise<void> {
  const galleries = await loadHomePage(document);
  if (!galleries) return;
  renderHeroPhoto(document, galleries);
  const grid = document.querySelector<HTMLElement>('[data-gallery-navigation]');
  if (grid) {
    mountJustifiedGrid(grid, '[data-gallery-card]', {
      gap: 12,
      targetRowHeight: 420,
      stackBelow: 640,
    });
  }
}

if (document.querySelector('[data-home-page]')) void startHomePage();
