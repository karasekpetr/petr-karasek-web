import { spawnSync } from 'node:child_process';
import { expect, test } from 'vitest';

test('skript na zmenšení fotek se v Node.js načte a bez parametrů poradí', () => {
  const { stderr } = spawnSync(process.execPath, ['scripts/shrink-photos.mjs'], {
    encoding: 'utf8',
  });
  expect(stderr).toContain('Použití: shrink-photos.mjs');
});
