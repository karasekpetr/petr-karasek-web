import type { PublicPhoto } from './gallery-types';

const SWIPE_DISTANCE = 45;

export function mountLightbox(root: Document, photos: PublicPhoto[]): () => void {
  const overlay = root.querySelector<HTMLElement>('[data-lightbox]');
  const image = root.querySelector<HTMLImageElement>('[data-lightbox-image]');
  const caption = root.querySelector<HTMLElement>('[data-lightbox-caption]');
  const counter = root.querySelector<HTMLElement>('[data-lightbox-counter]');
  if (!overlay || !image || !caption) return () => undefined;

  let currentIndex = 0;
  let trigger: HTMLElement | null = null;
  let touchStart: { x: number; y: number } | null = null;

  overlay.classList.toggle('lightbox--single', photos.length < 2);

  const at = (index: number) => photos[(index + photos.length) % photos.length];

  const showPhoto = (index: number) => {
    currentIndex = (index + photos.length) % photos.length;
    const photo = photos[currentIndex];
    // Náhled je už stažený z mřížky, ukáže se hned a velká verze ho pak nahradí.
    image.src = photo.thumbUrl;
    image.alt = photo.alt;
    image.style.setProperty('--photo-width', String(photo.width));
    image.style.setProperty('--photo-ratio', String(photo.width / photo.height));
    const full = new Image();
    full.onload = () => {
      if (photos[currentIndex] !== photo || overlay.hidden) return;
      image.src = photo.url;
      new Image().src = at(currentIndex + 1).url;
    };
    full.src = photo.url;
    caption.textContent = photo.caption ?? '';
    caption.hidden = !photo.caption;
    if (counter) counter.textContent = `${currentIndex + 1} / ${photos.length}`;
  };

  const open = (index: number, source: HTMLElement) => {
    trigger = source;
    overlay.hidden = false;
    showPhoto(index);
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
    if (!target.closest('[data-lightbox]')) return;
    if (target.closest('[data-lightbox-previous]')) showPhoto(currentIndex - 1);
    else if (target.closest('[data-lightbox-next]')) showPhoto(currentIndex + 1);
    // Zavírá křížek i klik do prázdna vedle fotografie.
    else if (!target.closest('img, figcaption')) close();
  };

  const onKeydown = (event: KeyboardEvent) => {
    if (overlay.hidden) return;
    if (event.key === 'Escape') close();
    if (event.key === 'ArrowLeft') showPhoto(currentIndex - 1);
    if (event.key === 'ArrowRight') showPhoto(currentIndex + 1);
  };

  const onTouchStart = (event: TouchEvent) => {
    // Dva prsty fotografii přibližují a posun přiblížené fotografie není listování.
    const zoomed = (window.visualViewport?.scale ?? 1) > 1.05;
    const [touch] = event.touches;
    touchStart =
      event.touches.length === 1 && !zoomed
        ? { x: touch.clientX, y: touch.clientY }
        : null;
  };

  const onTouchEnd = (event: TouchEvent) => {
    if (!touchStart || photos.length < 2) return;
    const [touch] = event.changedTouches;
    const x = touch.clientX - touchStart.x;
    const y = touch.clientY - touchStart.y;
    touchStart = null;
    if (Math.abs(x) < SWIPE_DISTANCE || Math.abs(x) < Math.abs(y) * 1.5) return;
    showPhoto(currentIndex + (x < 0 ? 1 : -1));
  };

  root.addEventListener('click', onClick);
  window.addEventListener('keydown', onKeydown);
  overlay.addEventListener('touchstart', onTouchStart, { passive: true });
  overlay.addEventListener('touchend', onTouchEnd);

  return () => {
    root.removeEventListener('click', onClick);
    window.removeEventListener('keydown', onKeydown);
    overlay.removeEventListener('touchstart', onTouchStart);
    overlay.removeEventListener('touchend', onTouchEnd);
  };
}
