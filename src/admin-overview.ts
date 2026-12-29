import { button, element, icon } from './admin-dom';
import { makeSortable } from './admin-sortable';
import type { AdminGallery } from './admin-types';
import { formatPhotoCount } from './format';

export interface OverviewOptions {
  galleries: readonly AdminGallery[];
  onOpen: (folderKey: string) => void;
  onCreate: (title: string) => void;
  onOrder: (folderKeys: string[]) => void;
}

function album(gallery: AdminGallery, onOpen: () => void): HTMLElement {
  const { photos, coverPhotoId, status } = gallery;
  const cover = photos.find((photo) => photo.id === coverPhotoId) ?? photos[0];
  const published = status === 'published';
  return element(
    'li',
    { className: 'admin-album', dataset: { gallery: gallery.folderKey } },
    button(
      cover?.ready
        ? element('img', {
            src: cover.thumbUrl,
            alt: '',
            loading: 'lazy',
            draggable: false,
          })
        : element(
            'span',
            { className: 'admin-tile__waiting' },
            cover ? 'Nasazuje se na web…' : 'Zatím bez fotek',
          ),
      onOpen,
      {
        className: 'admin-album__cover',
        ariaLabel: `Upravit galerii ${gallery.title}`,
        dataset: { handle: '' },
      },
    ),
    element('h2', {}, gallery.title),
    element(
      'p',
      {},
      formatPhotoCount(photos.length),
      element(
        'span',
        { className: `admin-badge${published ? ' admin-badge--published' : ''}` },
        published ? 'Na webu' : 'Není na webu',
      ),
    ),
  );
}

export function renderOverview(options: OverviewOptions): HTMLElement {
  const title = element('input', {
    name: 'newTitle',
    type: 'text',
    required: true,
    maxLength: 120,
    autocomplete: 'off',
    placeholder: 'Název nové galerie',
    ariaLabel: 'Název nové galerie',
  });
  const list = element(
    'ol',
    { className: 'admin-albums' },
    ...options.galleries.map((gallery) =>
      album(gallery, () => options.onOpen(gallery.folderKey)),
    ),
    element(
      'li',
      { className: 'admin-album admin-album--new' },
      element(
        'form',
        {
          dataset: { createGallery: '' },
          onsubmit: (event: Event) => {
            event.preventDefault();
            if (title.value.trim()) options.onCreate(title.value.trim());
          },
        },
        icon('plus'),
        element('strong', {}, 'Nová galerie'),
        title,
        element(
          'button',
          { type: 'submit', className: 'admin-button admin-button--primary' },
          'Vytvořit',
        ),
      ),
    ),
  );
  makeSortable(list, {
    items: '[data-gallery]',
    onChange: () =>
      options.onOrder(
        [...list.querySelectorAll<HTMLElement>('[data-gallery]')].map(
          (item) => item.dataset.gallery!,
        ),
      ),
  });
  return element(
    'section',
    { className: 'admin-overview' },
    element('h1', {}, 'Galerie'),
    list,
    options.galleries.length > 1
      ? element(
          'p',
          { className: 'admin-tips' },
          'Pořadí galerií na webu změníte přetažením, na telefonu po podržení prstu, z klávesnice Shift + šipkami.',
        )
      : null,
  );
}
