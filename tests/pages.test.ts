// @vitest-environment jsdom
import { afterEach, describe, expect, test } from 'vitest';

afterEach(() => {
  document.body.innerHTML = '';
  document.title = '';
});

describe('public pages', () => {
  test('renders every gallery as an image-led Czech link on the home page', async () => {
    const { renderGalleryNavigation } = await import('../src/home');
    const { galleries } = await import('../src/gallery-data');
    document.body.innerHTML = '<div data-gallery-navigation></div>';

    renderGalleryNavigation(document, galleries);

    const links = [
      ...document.querySelectorAll<HTMLAnchorElement>('[data-gallery-card]'),
    ];
    expect(links).toHaveLength(5);
    expect(links[0].href).toContain('gallery.html?slug=toulky-krajinou');
    expect(links[0].querySelector('img')?.alt).toBe(
      'Lesní cesta vedoucí k horskému jezeru',
    );
    expect(links[0].textContent).toContain('Toulky krajinou');
    expect(links[0].textContent).toContain('3 fotografie');
  });

  test('renders a gallery introduction and accessible photo controls', async () => {
    const { renderGalleryContent } = await import('../src/gallery-page');
    const { galleries } = await import('../src/gallery-data');
    document.body.innerHTML = `
      <main data-gallery-page>
        <div data-gallery-heading></div>
        <div data-photo-grid></div>
      </main>
    `;

    renderGalleryContent(document, galleries[0]);

    expect(document.title).toBe('Toulky krajinou — Petr Karásek');
    expect(document.querySelector('h1')?.textContent).toBe('Toulky krajinou');
    expect(document.querySelector('[data-gallery-intro]')?.textContent).toContain(
      'není kam spěchat',
    );
    expect(document.querySelectorAll('[data-photo-index]')).toHaveLength(3);
    expect(
      document.querySelector('[data-photo-index="0"]')?.getAttribute('aria-label'),
    ).toBe('Zobrazit fotografii: Lesní cesta vedoucí k horskému jezeru');
  });

  test('shows a useful route home when the gallery slug does not exist', async () => {
    const { renderGalleryContent } = await import('../src/gallery-page');
    document.body.innerHTML = '<main data-gallery-page></main>';

    renderGalleryContent(document, undefined);

    expect(document.querySelector('h1')?.textContent).toBe('Galerie nebyla nalezena');
    expect(document.querySelector('a')?.getAttribute('href')).toBe('index.html');
  });
});
