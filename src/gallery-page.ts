import { formatPhotoCount } from './format';
import { type PublicGallery, parsePublicGallery } from './gallery-types';
import { mountJustifiedGrid } from './justified-grid';
import { mountLightbox } from './lightbox';
import './styles.css';

type RequestFunction = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

function renderGalleryMessage(
  root: Document,
  message: string,
  role: 'status' | 'alert',
): void {
  const heading = root.querySelector<HTMLElement>('[data-gallery-heading]');
  const grid = root.querySelector<HTMLElement>('[data-photo-grid]');
  if (!heading) return;
  const paragraph = root.createElement('p');
  paragraph.className = `page-message page-message--${role}`;
  paragraph.setAttribute('role', role);
  paragraph.textContent = message;
  heading.replaceChildren(paragraph);
  grid?.replaceChildren();
}

function renderNotFound(root: Document): void {
  const page = root.querySelector<HTMLElement>('[data-gallery-page]');
  if (!page) return;
  root.title = 'Galerie nebyla nalezena — Petr Karásek';
  const section = root.createElement('section');
  section.className = 'not-found';
  const eyebrow = root.createElement('p');
  eyebrow.className = 'eyebrow';
  eyebrow.textContent = 'Chyba 404';
  const heading = root.createElement('h1');
  heading.textContent = 'Galerie nebyla nalezena';
  const explanation = root.createElement('p');
  explanation.textContent =
    'Odkaz možná není aktuální nebo galerie není veřejně dostupná.';
  const link = root.createElement('a');
  link.className = 'text-link';
  link.href = 'index.html';
  link.textContent = 'Zpět na všechny galerie →';
  section.append(eyebrow, heading, explanation, link);
  page.replaceChildren(section);
}

export function renderGalleryContent(
  root: Document,
  gallery: PublicGallery | undefined,
): void {
  if (!gallery) {
    renderNotFound(root);
    return;
  }

  root.title = `${gallery.title} — Petr Karásek`;
  const heading = root.querySelector<HTMLElement>('[data-gallery-heading]');
  const grid = root.querySelector<HTMLElement>('[data-photo-grid]');
  if (!heading || !grid) return;

  const backLink = root.createElement('a');
  backLink.className = 'back-link';
  backLink.href = 'index.html#galerie';
  backLink.textContent = '← Všechny galerie';
  const meta = root.createElement('div');
  meta.className = 'gallery-heading__meta';
  const eyebrow = root.createElement('p');
  eyebrow.className = 'eyebrow';
  eyebrow.textContent = `Fotografická série · ${formatPhotoCount(gallery.photos.length)}`;
  const title = root.createElement('h1');
  title.textContent = gallery.title;
  meta.append(eyebrow, title);
  const introduction = root.createElement('p');
  introduction.className = 'gallery-intro';
  introduction.dataset.galleryIntro = '';
  introduction.textContent = gallery.introduction;
  heading.replaceChildren(backLink, meta);
  if (gallery.introduction) heading.append(introduction);

  const fragment = root.createDocumentFragment();
  gallery.photos.forEach((photo, index) => {
    const button = root.createElement('button');
    button.className = 'photo-tile';
    button.type = 'button';
    button.dataset.photoIndex = String(index);
    button.dataset.layoutId = photo.id;
    button.dataset.width = String(photo.width);
    button.dataset.height = String(photo.height);
    button.setAttribute('aria-label', `Zobrazit fotografii: ${photo.alt}`);
    const image = root.createElement('img');
    image.src = photo.thumbUrl;
    image.width = photo.width;
    image.height = photo.height;
    image.alt = photo.alt;
    image.loading = index === 0 ? 'eager' : 'lazy';
    button.append(image);
    fragment.append(button);
  });
  grid.replaceChildren(fragment);
}

export async function loadGalleryPage(
  root: Document,
  folderKey: string,
  request: RequestFunction = fetch,
  preview = false,
): Promise<PublicGallery | null> {
  if (!folderKey) {
    renderNotFound(root);
    return null;
  }
  renderGalleryMessage(root, 'Načítám galerii…', 'status');
  try {
    const key = encodeURIComponent(folderKey);
    const response = await request(
      preview ? `/api/admin/galleries/${key}/preview` : `/api/public/galleries/${key}`,
    );
    if (response.status === 404 && preview) {
      renderGalleryMessage(
        root,
        'Náhled bude k dispozici, jakmile se nasadí první fotografie.',
        'status',
      );
      return null;
    }
    if (response.status === 404) {
      renderNotFound(root);
      return null;
    }
    if (!response.ok) throw new Error(`API odpovědělo stavem ${response.status}.`);
    const gallery = parsePublicGallery(await response.json());
    renderGalleryContent(root, gallery);
    return gallery;
  } catch {
    renderGalleryMessage(
      root,
      'Galerii se nepodařilo načíst. Zkuste stránku obnovit.',
      'alert',
    );
    return null;
  }
}

async function startGalleryPage(): Promise<void> {
  const parameters = new URLSearchParams(window.location.search);
  // Náhled z administrace; bez přihlášení správce ho server odmítne.
  const preview = parameters.has('nahled');
  if (preview) {
    // Odkazy by v rámu náhledu odvedly na jinou stránku.
    document.addEventListener('click', (event) => {
      if ((event.target as Element).closest('a[href]')) event.preventDefault();
    });
  }
  const folderKey = parameters.get('slug') ?? '';
  const gallery = await loadGalleryPage(document, folderKey, fetch, preview);
  if (!gallery) return;
  const grid = document.querySelector<HTMLElement>('[data-photo-grid]');
  if (grid) {
    mountJustifiedGrid(grid, '[data-photo-index]', {
      gap: 12,
      targetRowHeight: 360,
      stackBelow: 640,
    });
  }
  mountLightbox(document, gallery.photos);
}

if (document.querySelector('[data-gallery-page]')) void startGalleryPage();
