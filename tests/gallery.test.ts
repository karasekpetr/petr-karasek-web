// @vitest-environment jsdom
import { afterEach, describe, expect, test } from 'vitest';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('gallery catalogue', () => {
  test('offers five uniquely addressable Czech sample galleries', async () => {
    const { galleries, getGallery } = await import('../src/gallery-data');

    expect(galleries).toHaveLength(5);
    expect(new Set(galleries.map((gallery) => gallery.slug)).size).toBe(5);
    expect(getGallery('toulky-krajinou')?.title).toBe('Toulky krajinou');
    expect(getGallery('neexistuje')).toBeUndefined();
    expect(galleries.every((gallery) => gallery.photos.length >= 3)).toBe(true);
    expect(galleries[0].photos.map((photo) => photo.src)).toEqual([
      '/galleries/toulky-krajinou/img1.jpeg',
      '/galleries/toulky-krajinou/img5.jpg',
      '/galleries/toulky-krajinou/img3.jpeg',
    ]);
  });
});

describe('lightbox', () => {
  test('opens a selected photo and wraps keyboard navigation', async () => {
    const { mountLightbox } = await import('../src/lightbox');
    document.body.innerHTML = `
      <button data-photo-index="0">První fotografie</button>
      <button data-photo-index="1">Druhá fotografie</button>
      <div data-lightbox hidden>
        <button data-lightbox-close>Zavřít</button>
        <button data-lightbox-previous>Předchozí</button>
        <img data-lightbox-image alt="">
        <p data-lightbox-caption></p>
        <button data-lightbox-next>Další</button>
      </div>
    `;
    const photos = [
      {
        id: 'first',
        src: '/first.jpg',
        width: 800,
        height: 600,
        alt: 'První',
        caption: 'Popisek první',
      },
      { id: 'second', src: '/second.jpg', width: 900, height: 600, alt: 'Druhá' },
    ];

    const dispose = mountLightbox(document, photos);
    (document.querySelector('[data-photo-index="0"]') as HTMLButtonElement).click();

    const dialog = document.querySelector('[data-lightbox]') as HTMLElement;
    const image = document.querySelector('[data-lightbox-image]') as HTMLImageElement;
    expect(dialog.hidden).toBe(false);
    expect(image.getAttribute('src')).toBe('/first.jpg');
    expect(image.alt).toBe('První');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    expect(image.getAttribute('src')).toBe('/second.jpg');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(dialog.hidden).toBe(true);
    dispose();
  });
});
