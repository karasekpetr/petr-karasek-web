import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'vitest';

const repositoryRoot = resolve(import.meta.dirname, '..');

test('keeps local Cloudflare Access bypass settings out of Git', () => {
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

test('keeps placeholder Cloudflare values outside Wrangler default config discovery', () => {
  expect(existsSync(resolve(repositoryRoot, 'wrangler.jsonc'))).toBe(false);
  expect(existsSync(resolve(repositoryRoot, 'wrangler.example.jsonc'))).toBe(true);
});

test('starts the local Pages Functions environment through npm run dev', () => {
  const output =
    process.platform === 'win32'
      ? execFileSync('cmd.exe', ['/d', '/s', '/c', 'npm run dev -- --help'], {
          cwd: repositoryRoot,
          encoding: 'utf8',
        })
      : execFileSync('npm', ['run', 'dev', '--', '--help'], {
          cwd: repositoryRoot,
          encoding: 'utf8',
        });

  expect(output).toContain('Develop your full-stack Pages application locally');
  expect(output).toMatch(/--d1 DB=(?:\*{3}|00000000-0000-0000-0000-000000000000)/);
});
