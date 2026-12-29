// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('lightbox', () => {
  test('otevře API fotografii a cyklicky prochází klávesnicí', async () => {
    const { mountLightbox } = await import('../src/lightbox');
    // jsdom obrázky nestahuje; dokončení velké verze řídí test.
    const loading: Array<{ src: string; onload?: () => void }> = [];
    vi.stubGlobal(
      'Image',
      class {
        src = '';
        onload?: () => void;
        constructor() {
          loading.push(this);
        }
      },
    );
    document.body.innerHTML = `
      <button data-photo-index="0">První fotografie</button>
      <button data-photo-index="1">Druhá fotografie</button>
      <div data-lightbox hidden>
        <button data-lightbox-close>Zavřít</button>
        <button data-lightbox-previous>Předchozí</button>
        <img data-lightbox-image alt="">
        <p data-lightbox-caption></p>
        <p data-lightbox-counter></p>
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
    expect(image.getAttribute('src')).toBe('/first-nahled.jpg');
    expect(image.style.getPropertyValue('--photo-width')).toBe('800');
    loading[0].onload?.();
    expect(image.getAttribute('src')).toBe('/first.jpg');
    expect(loading.map((item) => item.src)).toEqual(['/first.jpg', '/second.jpg']);
    expect(image.alt).toBe('První');
    const counter = document.querySelector('[data-lightbox-counter]')!;
    expect(counter.textContent).toBe('1 / 2');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    expect(image.getAttribute('src')).toBe('/second-nahled.jpg');
    expect(counter.textContent).toBe('2 / 2');

    const swipe = (from: number, to: number) => {
      for (const [type, x] of [
        ['touchstart', from],
        ['touchend', to],
      ] as const) {
        const touch = { clientX: x, clientY: 100 };
        dialog.dispatchEvent(
          Object.assign(new Event(type), { touches: [touch], changedTouches: [touch] }),
        );
      }
    };
    swipe(300, 100);
    expect(counter.textContent).toBe('1 / 2');
    // Opožděná velká verze už opuštěné fotografie nesmí přepsat tu aktuální.
    loading[2].onload?.();
    expect(image.getAttribute('src')).toBe('/first-nahled.jpg');
    swipe(300, 290);
    expect(counter.textContent).toBe('1 / 2');

    image.click();
    expect(dialog.hidden).toBe(false);

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(dialog.hidden).toBe(true);
    dispose();
  });
});
