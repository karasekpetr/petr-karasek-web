import { getGallery, type Gallery } from './gallery-data';
import { mountJustifiedGrid } from './justified-grid';
import { mountLightbox } from './lightbox';
import './styles.css';

export function renderGalleryContent(
  root: Document,
  gallery: Gallery | undefined,
): void {
  const page = root.querySelector<HTMLElement>('[data-gallery-page]');
  if (!page) return;

  if (!gallery) {
    root.title = 'Galerie nebyla nalezena — Petr Karásek';
    page.innerHTML = `
      <section class="not-found">
        <p class="eyebrow">Chyba 404</p>
        <h1>Galerie nebyla nalezena</h1>
        <p>Odkaz možná není aktuální nebo byla galerie přesunuta.</p>
        <a class="text-link" href="index.html">Zpět na všechny galerie <span>→</span></a>
      </section>
    `;
    return;
  }

  root.title = `${gallery.title} — Petr Karásek`;
  const heading = root.querySelector<HTMLElement>('[data-gallery-heading]');
  const grid = root.querySelector<HTMLElement>('[data-photo-grid]');
  if (!heading || !grid) return;

  heading.innerHTML = `
    <a class="back-link" href="index.html#galerie">← Všechny galerie</a>
    <div class="gallery-heading__meta">
      <p class="eyebrow">Fotografická série · ${gallery.photos.length} fotografie</p>
      <h1>${gallery.title}</h1>
    </div>
    <p class="gallery-intro" data-gallery-intro>${gallery.intro}</p>
  `;

  grid.innerHTML = gallery.photos
    .map(
      (photo, index) => `
        <button
          class="photo-tile"
          type="button"
          data-photo-index="${index}"
          data-layout-id="${photo.id}"
          data-width="${photo.width}"
          data-height="${photo.height}"
          aria-label="Zobrazit fotografii: ${photo.alt}"
        >
          <img
            src="${photo.src}"
            width="${photo.width}"
            height="${photo.height}"
            alt="${photo.alt}"
            loading="${index === 0 ? 'eager' : 'lazy'}"
          >
        </button>
      `,
    )
    .join('');
}

function startGalleryPage(): void {
  const slug = new URLSearchParams(window.location.search).get('slug') ?? '';
  const gallery = getGallery(slug);
  renderGalleryContent(document, gallery);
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

if (document.querySelector('[data-gallery-page]')) startGalleryPage();
