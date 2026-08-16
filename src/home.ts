import { type PublicGallery, parsePublicGalleries } from './gallery-types';
import { mountJustifiedGrid } from './justified-grid';
import './styles.css';

type RequestFunction = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

function formatPhotoCount(count: number): string {
  if (count === 1) return '1 fotografie';
  if (count >= 2 && count <= 4) return `${count} fotografie`;
  return `${count} fotografií`;
}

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

export function renderGalleryNavigation(root: Document, items: PublicGallery[]): void {
  const container = root.querySelector<HTMLElement>('[data-gallery-navigation]');
  if (!container) return;

  const fragment = root.createDocumentFragment();
  for (const gallery of items) {
    const link = root.createElement('a');
    link.className = 'gallery-card';
    link.dataset.galleryCard = '';
    link.dataset.layoutId = gallery.folderKey;
    link.dataset.width = String(gallery.cover.width);
    link.dataset.height = String(gallery.cover.height);
    link.href = `gallery.html?slug=${encodeURIComponent(gallery.folderKey)}`;

    const image = root.createElement('img');
    image.src = gallery.cover.url;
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
