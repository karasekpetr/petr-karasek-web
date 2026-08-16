import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

test('home page introduces the future photo gallery', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');

  assert.match(html, /<html\s+lang="en">/i);
  assert.match(html, /<title>[^<]+<\/title>/i);
  assert.match(html, /<link[^>]+href="styles\.css"[^>]*>/i);
  assert.match(html, /Hello, world\./i);
  assert.match(html, /photo gallery/i);
  assert.equal((html.match(/<h1(?:\s[^>]*)?>/gi) ?? []).length, 1);
});
