import { expect, test } from 'vitest';
import type { UserConfig } from 'vite';
import viteConfig from '../vite.config';

test('exposes a plugins array for Cloudflare deployment integration', () => {
  const config = viteConfig as UserConfig;

  expect(config.plugins).toEqual([]);
});

test('builds the Czech admin page as a separate Vite entry', () => {
  const config = viteConfig as UserConfig;
  const input = config.build?.rollupOptions?.input;

  expect(input).toMatchObject({
    home: expect.stringMatching(/index\.html$/),
    gallery: expect.stringMatching(/gallery\.html$/),
    about: expect.stringMatching(/about\.html$/),
    admin: expect.stringMatching(/admin\.html$/),
  });
});
