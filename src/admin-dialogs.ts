import { button, element, field, icon } from './admin-dom';
import type { AdminPhoto } from './admin-types';

function openDialog(
  className: string,
  label: string,
  children: HTMLElement[],
  onClose: (result: string) => void = () => undefined,
): HTMLDialogElement {
  const dialog = element(
    'dialog',
    {
      className: `admin-dialog ${className}`,
      ariaLabel: label,
      onclick: (event) => {
        // Obsah dialog celý zakrývá, přímý zásah tedy znamená klik vedle něj.
        if (event.target === dialog) dialog.close();
      },
      onclose: () => {
        dialog.remove();
        onClose(dialog.returnValue);
      },
    },
    ...children,
  );
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

export function confirmDialog(
  message: string,
  action: string,
  cancel = 'Zrušit',
): Promise<boolean> {
  return new Promise((resolve) => {
    const dialog = openDialog(
      'admin-dialog--confirm',
      message,
      [
        element(
          'div',
          { className: 'admin-confirm' },
          element('p', {}, message),
          element(
            'div',
            { className: 'admin-confirm__actions' },
            button(cancel, () => dialog.close()),
            button(action, () => dialog.close('ano'), {
              className: 'admin-button admin-button--primary',
              dataset: { confirm: '' },
            }),
          ),
        ),
      ],
      (result) => resolve(result === 'ano'),
    );
  });
}

export interface PhotoDetailOptions {
  photos: readonly AdminPhoto[];
  start: string;
  source: (photo: AdminPhoto) => string | undefined;
  isCover: (photo: AdminPhoto) => boolean;
  isHero: (photo: AdminPhoto) => boolean;
  onEdit: (photo: AdminPhoto) => void;
  onCover: (photo: AdminPhoto) => void;
  onHero: (photo: AdminPhoto) => void;
  onClose: (photo: AdminPhoto) => void;
}

/** Celá fotografie s popisky; šipkami lze popsat celou galerii bez zavírání. */
export function openPhotoDetail(options: PhotoDetailOptions): void {
  const { photos } = options;
  let index = Math.max(
    0,
    photos.findIndex((photo) => photo.id === options.start),
  );
  const image = element('div', { className: 'admin-detail__image' });
  const name = element('h2', {});
  const position = element('p', { className: 'admin-hint' });
  const text = (key: 'caption' | 'alt', maxLength: number) => {
    const control = element('textarea', {
      rows: 3,
      maxLength,
      dataset: { detail: key },
      oninput: () => {
        photos[index][key] = control.value.replace(/\s*\n\s*/g, ' ');
        options.onEdit(photos[index]);
      },
    });
    return control;
  };
  const caption = text('caption', 500);
  const alt = text('alt', 300);
  const cover = button('', () => {
    options.onCover(photos[index]);
    show(index);
  });
  const hero = button(
    '',
    () => {
      options.onHero(photos[index]);
      show(index);
    },
    { dataset: { hero: '' } },
  );
  const previous = button(icon('back'), () => show(index - 1), {
    className: 'admin-button admin-button--icon',
    ariaLabel: 'Předchozí fotografie',
  });
  const next = button(icon('next'), () => show(index + 1), {
    className: 'admin-button admin-button--icon',
    ariaLabel: 'Další fotografie',
    dataset: { next: '' },
  });

  const show = (requested: number) => {
    index = Math.min(photos.length - 1, Math.max(0, requested));
    const photo = photos[index];
    const source = options.source(photo);
    image.replaceChildren(
      source
        ? element('img', { src: source, alt: photo.alt || photo.name })
        : element('p', { className: 'admin-hint' }, 'Fotografie se nasazuje na web.'),
    );
    name.textContent = photo.name;
    position.textContent = `${index + 1} z ${photos.length}`;
    caption.value = photo.caption;
    alt.value = photo.alt;
    const isCover = options.isCover(photo);
    cover.replaceChildren(
      icon('star'),
      isCover ? 'Úvodní fotka galerie' : 'Nastavit jako úvodní',
    );
    cover.classList.toggle('is-active', isCover);
    const isHero = options.isHero(photo);
    hero.replaceChildren(
      icon('hero'),
      isHero ? 'Zrušit ze záhlaví webu' : 'Použít v záhlaví webu',
    );
    hero.classList.toggle('is-active', isHero);
    previous.disabled = index === 0;
    next.disabled = index === photos.length - 1;
  };

  const dialog = openDialog(
    'admin-dialog--detail',
    'Popis fotografie',
    [
      element(
        'div',
        { className: 'admin-detail' },
        image,
        element(
          'div',
          { className: 'admin-detail__panel' },
          element(
            'div',
            { className: 'admin-detail__top' },
            previous,
            position,
            next,
            button(icon('close'), () => dialog.close(), {
              className: 'admin-button admin-button--icon',
              ariaLabel: 'Zavřít',
              dataset: { close: '' },
            }),
          ),
          name,
          field('Popisek', caption, 'Zobrazí se u fotky na webu.'),
          field(
            'Popis obrázku',
            alt,
            'Pro nevidomé a vyhledávače. Když ho nevyplníte, použije se popisek.',
          ),
          cover,
          hero,
        ),
      ),
    ],
    () => options.onClose(photos[index]),
  );
  dialog.addEventListener('keydown', (event) => {
    if (event.target instanceof HTMLTextAreaElement) return;
    if (event.key === 'ArrowLeft') show(index - 1);
    if (event.key === 'ArrowRight') show(index + 1);
  });
  show(index);
}

/** Skutečná veřejná stránka galerie v rámu, i když galerie ještě není na webu. */
export function openPreview(address: string, note: string, what = 'galerie'): void {
  const label = what === 'galerie' ? 'Náhled galerie' : 'Náhled stránky';
  const frame = element('iframe', { src: address, title: label });
  const devices = ['Počítač', 'Telefon'].map((label, index) =>
    button(
      label,
      () => {
        frame.classList.toggle('is-phone', index === 1);
        devices.forEach((one, other) => (one.ariaPressed = String(other === index)));
      },
      { ariaPressed: String(index === 0) },
    ),
  );
  const dialog = openDialog('admin-dialog--preview', label, [
    element(
      'div',
      { className: 'admin-preview' },
      element(
        'div',
        { className: 'admin-preview__top' },
        element('strong', {}, `Takhle ${what} vypadá na webu`),
        element('span', { className: 'admin-hint' }, note),
        element('div', { className: 'admin-switch' }, ...devices),
        button(icon('close'), () => dialog.close(), {
          className: 'admin-button admin-button--icon',
          ariaLabel: 'Zavřít náhled',
          dataset: { close: '' },
        }),
      ),
      element('div', { className: 'admin-preview__stage' }, frame),
    ),
  ]);
}
