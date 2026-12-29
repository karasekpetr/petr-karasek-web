import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import ts from 'typescript';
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

test('deploys the compiled API, static site and D1 database as the foto Worker', () => {
  const { config, error } = ts.parseConfigFileTextToJson(
    'wrangler.jsonc',
    readFileSync(resolve(repositoryRoot, 'wrangler.jsonc'), 'utf8'),
  );

  expect(error).toBeUndefined();
  expect(config).toMatchObject({
    name: 'foto',
    main: './build/worker/index.js',
    assets: { directory: './dist', binding: 'ASSETS' },
    d1_databases: [{ binding: 'DB', migrations_dir: 'migrations' }],
  });
});

test('never deploys the local Access bypass', () => {
  const config = readFileSync(resolve(repositoryRoot, 'wrangler.jsonc'), 'utf8');

  expect(config).not.toContain('LOCAL_AUTH_BYPASS');
  expect(config).not.toMatch(/"ENVIRONMENT"/);
});

test('starts the local Worker environment through npm run dev', () => {
  const command = 'npm run dev -- --help';
  const output =
    process.platform === 'win32'
      ? execFileSync('cmd.exe', ['/d', '/s', '/c', command], {
          cwd: repositoryRoot,
          encoding: 'utf8',
        })
      : execFileSync('sh', ['-c', command], { cwd: repositoryRoot, encoding: 'utf8' });

  expect(output).toContain('Compiled Worker successfully');
  expect(output).toContain('Start a local server for developing your Worker');
}, 60_000);
