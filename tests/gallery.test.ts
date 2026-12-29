// @vitest-environment jsdom
import { afterEach, describe, expect, test } from 'vitest';

afterEach(() => {
  document.body.innerHTML = '';
});

describe('lightbox', () => {
  test('otevře API fotografii a cyklicky prochází klávesnicí', async () => {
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
        url: '/first.jpg',
        thumbUrl: '/first-nahled.jpg',
        width: 800,
        height: 600,
        mimeType: 'image/jpeg' as const,
        alt: 'První',
        caption: 'Popisek první',
      },
      {
        id: 'second',
        url: '/second.jpg',
        thumbUrl: '/second-nahled.jpg',
        width: 900,
        height: 600,
        mimeType: 'image/jpeg' as const,
        alt: 'Druhá',
      },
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
