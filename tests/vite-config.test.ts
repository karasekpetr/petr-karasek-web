import { expect, test } from 'vitest';
import type { UserConfig } from 'vite';
import viteConfig from '../vite.config';

test('exposes a plugins array for Cloudflare deployment integration', () => {
  const config = viteConfig as UserConfig;

  expect(config.plugins).toEqual([]);
});
