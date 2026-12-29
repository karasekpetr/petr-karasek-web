import { button, element, icon } from './admin-dom';
import { chosenHero, defaultHero, type ChosenHero } from './admin-hero';
import { makeSortable } from './admin-sortable';
import type { TextPage } from './admin-texts';
import type { AdminGallery, AdminPhoto } from './admin-types';
import { formatPhotoCount } from './format';

export interface OverviewOptions {
  galleries: readonly AdminGallery[];
  heroPhotoId: string | null;
  onResetHero: () => void;
  /** Současné znění textu na webu */
  text: (key: string) => string;
  onTexts: (page: TextPage) => void;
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

function heroDescription({ gallery, onWeb }: ChosenHero): string {
  const title = `„${gallery.title}“`;
  if (onWeb) return `Vybraná fotka z galerie ${title}.`;
  return gallery.status === 'published'
    ? `Vybraná fotka z galerie ${title} se právě nasazuje na web.`
    : `Vybraná fotka je v galerii ${title}, která není na webu. Zatím se ukazuje úvodní fotka první galerie.`;
}

interface PageCard {
  page: TextPage;
  name: string;
  /** Nadpis stránky po řádcích */
  lines: HTMLElement[];
  photo?: AdminPhoto | null;
  description: string;
  action?: HTMLElement | null;
}

/** Karta stránky: zmenšenina s jejím nadpisem a vstup do úprav textů. */
function pageCard(card: PageCard, onTexts: OverviewOptions['onTexts']): HTMLElement {
  const { page, name, lines, photo, description, action = null } = card;
  const open = () => onTexts(page);
  return element(
    'section',
    { className: 'admin-page-card', dataset: { page } },
    // Totéž dělá tlačítko vedle, pro klávesnici a čtečky proto stačí jedno.
    button(
      [
        photo
          ? element('img', { src: photo.thumbUrl, alt: '', loading: 'lazy' })
          : null,
        element('span', { className: 'admin-page-card__title' }, ...lines),
      ],
      open,
      { className: 'admin-page-card__view', tabIndex: -1, ariaHidden: 'true' },
    ),
    element(
      'div',
      {},
      element('h2', {}, name),
      element('p', {}, description),
      element(
        'div',
        { className: 'admin-page-card__actions' },
        button('Upravit texty', open, {
          ariaLabel: `Upravit texty: ${name}`,
          dataset: { texts: page },
        }),
        action,
      ),
    ),
  );
}

function pageCards(options: OverviewOptions): HTMLElement {
  const chosen = chosenHero(options.galleries, options.heroPhotoId);
  const photo = chosen?.onWeb ? chosen.photo : defaultHero(options.galleries);
  let description = 'Fotka v záhlaví se ukáže, až bude na webu první galerie.';
  if (chosen) description = heroDescription(chosen);
  else if (photo) {
    description =
      'V záhlaví je úvodní fotka první galerie. Jinou vyberete v galerii tlačítkem Záhlaví.';
  }
  const line = (tag: 'span' | 'em', key: string) => element(tag, {}, options.text(key));
  const home = pageCard(
    {
      page: 'uvod',
      name: 'Úvodní stránka',
      lines: [
        line('span', 'home-title-1'),
        line('span', 'home-title-2'),
        line('em', 'home-title-3'),
      ],
      photo,
      description,
      action: chosen
        ? button('Zrušit výběr fotky', options.onResetHero, {
            className: 'admin-textbutton',
            dataset: { resetHero: '' },
          })
        : null,
    },
    options.onTexts,
  );
  home.dataset.heroSummary = '';
  const about = pageCard(
    {
      page: 'o-mne',
      name: 'O mně',
      lines: [
        line('span', 'about-title-1'),
        line('em', 'about-title-2'),
        line('span', 'about-title-3'),
      ],
      description: options.text('about-lead'),
    },
    options.onTexts,
  );
  return element('div', { className: 'admin-page-cards' }, home, about);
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
    element('h1', {}, 'Texty'),
    pageCards(options),
    element(
      'header',
      {},
      element('h1', {}, 'Galerie'),
      options.galleries.length > 1
        ? element(
            'p',
            { className: 'admin-hint' },
            'Pořadí na webu změníte přetažením, na telefonu po podržení prstu, z klávesnice Shift + šipkami.',
          )
        : null,
    ),
    list,
  );
}
