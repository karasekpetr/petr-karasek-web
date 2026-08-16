import type { PublicPhoto } from './gallery-types';

export function mountLightbox(root: Document, photos: PublicPhoto[]): () => void {
  const overlay = root.querySelector<HTMLElement>('[data-lightbox]');
  const image = root.querySelector<HTMLImageElement>('[data-lightbox-image]');
  const caption = root.querySelector<HTMLElement>('[data-lightbox-caption]');
  if (!overlay || !image || !caption) return () => undefined;

  let currentIndex = 0;
  let trigger: HTMLElement | null = null;

  const showPhoto = (index: number) => {
    currentIndex = (index + photos.length) % photos.length;
    const photo = photos[currentIndex];
    image.src = photo.url;
    image.alt = photo.alt;
    caption.textContent = photo.caption ?? '';
    caption.hidden = !photo.caption;
  };

  const open = (index: number, source: HTMLElement) => {
    trigger = source;
    showPhoto(index);
    overlay.hidden = false;
    overlay.setAttribute('aria-hidden', 'false');
    root.body.classList.add('lightbox-open');
    root.querySelector<HTMLButtonElement>('[data-lightbox-close]')?.focus();
  };

  const close = () => {
    overlay.hidden = true;
    overlay.setAttribute('aria-hidden', 'true');
    root.body.classList.remove('lightbox-open');
    trigger?.focus();
  };

  const onClick = (event: Event) => {
    const target = event.target as HTMLElement;
    const photoTrigger = target.closest<HTMLElement>('[data-photo-index]');
    if (photoTrigger) {
      open(Number(photoTrigger.dataset.photoIndex), photoTrigger);
      return;
    }
    if (target.closest('[data-lightbox-close]')) close();
    if (target.closest('[data-lightbox-previous]')) showPhoto(currentIndex - 1);
    if (target.closest('[data-lightbox-next]')) showPhoto(currentIndex + 1);
  };

  const onKeydown = (event: KeyboardEvent) => {
    if (overlay.hidden) return;
    if (event.key === 'Escape') close();
    if (event.key === 'ArrowLeft') showPhoto(currentIndex - 1);
    if (event.key === 'ArrowRight') showPhoto(currentIndex + 1);
  };

  root.addEventListener('click', onClick);
  window.addEventListener('keydown', onKeydown);

  return () => {
    root.removeEventListener('click', onClick);
    window.removeEventListener('keydown', onKeydown);
  };
}
