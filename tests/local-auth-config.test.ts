import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';

test('keeps local Cloudflare Access bypass settings out of Git', () => {
  const repositoryRoot = resolve(import.meta.dirname, '..');

  expect(
    execFileSync(
      'git',
      [
        '-c',
        `safe.directory=${repositoryRoot.replaceAll('\\', '/')}`,
        'check-ignore',
        '--no-index',
        '.dev.vars',
      ],
      { cwd: repositoryRoot, encoding: 'utf8' },
    ).trim(),
  ).toBe('.dev.vars');
});
