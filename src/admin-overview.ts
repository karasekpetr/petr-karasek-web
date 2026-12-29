import { button, element, icon } from './admin-dom';
import { chosenHero, defaultHero } from './admin-hero';
import { makeSortable } from './admin-sortable';
import type { AdminGallery } from './admin-types';
import { formatPhotoCount } from './format';

export interface OverviewOptions {
  galleries: readonly AdminGallery[];
  heroPhotoId: string | null;
  onResetHero: () => void;
  onTexts: () => void;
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

function heroSummary(options: OverviewOptions): HTMLElement | null {
  const chosen = chosenHero(options.galleries, options.heroPhotoId);
  const automatic = defaultHero(options.galleries);
  const shown = chosen?.onWeb ? chosen.photo : automatic;
  if (!chosen && !shown) return null;
  const title = chosen && `„${chosen.gallery.title}“`;
  let description =
    'Automaticky úvodní fotka první galerie. Jinou vyberete v galerii tlačítkem Záhlaví.';
  if (chosen?.onWeb) description = `Vybraná fotka z galerie ${title}.`;
  else if (chosen?.gallery.status === 'published') {
    description = `Vybraná fotka z galerie ${title} se právě nasazuje na web.`;
  } else if (chosen) {
    description = `Vybraná fotka je v galerii ${title}, která není na webu. Zatím se ukazuje úvodní fotka první galerie.`;
  }
  return element(
    'section',
    { className: 'admin-setting', dataset: { heroSummary: '' } },
    shown ? element('img', { src: shown.thumbUrl, alt: '', loading: 'lazy' }) : null,
    element(
      'div',
      {},
      element('h2', {}, 'Fotka v záhlaví webu'),
      element('p', {}, description),
      chosen
        ? button('Zrušit výběr', options.onResetHero, {
            className: 'admin-textbutton',
            dataset: { resetHero: '' },
          })
        : null,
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
    heroSummary(options),
    element(
      'section',
      { className: 'admin-setting' },
      element(
        'div',
        {},
        element('h2', {}, 'Texty na webu'),
        element('p', {}, 'Nadpisy a texty na stránce O mně a na úvodní stránce.'),
        button('Upravit texty', options.onTexts, {
          className: 'admin-textbutton',
          dataset: { texts: '' },
        }),
      ),
    ),
  );
}
