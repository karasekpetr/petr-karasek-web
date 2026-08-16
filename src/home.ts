import { galleries, type Gallery } from './gallery-data';
import { mountJustifiedGrid } from './justified-grid';
import './styles.css';

function formatPhotoCount(count: number): string {
  if (count === 1) return '1 fotografie';
  if (count >= 2 && count <= 4) return `${count} fotografie`;
  return `${count} fotografií`;
}

export function renderGalleryNavigation(root: Document, items: Gallery[]): void {
  const container = root.querySelector<HTMLElement>('[data-gallery-navigation]');
  if (!container) return;

  container.innerHTML = items
    .map(
      (gallery) => `
        <a
          class="gallery-card"
          data-gallery-card
          data-layout-id="${gallery.slug}"
          data-width="${gallery.thumbnail.width}"
          data-height="${gallery.thumbnail.height}"
          href="gallery.html?slug=${gallery.slug}"
        >
          <img
            src="${gallery.thumbnail.src}"
            width="${gallery.thumbnail.width}"
            height="${gallery.thumbnail.height}"
            alt="${gallery.thumbnail.alt}"
            loading="lazy"
          >
          <span class="gallery-card__shade" aria-hidden="true"></span>
          <span class="gallery-card__content">
            <span>
              <strong>${gallery.title}</strong>
              <small>${formatPhotoCount(gallery.photos.length)}</small>
            </span>
            <span class="gallery-card__arrow" aria-hidden="true">↗</span>
          </span>
        </a>
      `,
    )
    .join('');
}

function startHomePage(): void {
  renderGalleryNavigation(document, galleries);
  const grid = document.querySelector<HTMLElement>('[data-gallery-navigation]');
  if (grid) {
    mountJustifiedGrid(grid, '[data-gallery-card]', {
      gap: 12,
      targetRowHeight: 420,
      stackBelow: 640,
    });
  }
}

if (document.querySelector('[data-home-page]')) startHomePage();
