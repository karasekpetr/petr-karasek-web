import { describe, expect, test } from 'vitest';

import { GitHubPhotoStore } from '../functions/_lib/github';
import { FakeGitHub } from './helpers/fake-github';

function store(
  github: FakeGitHub,
  token = 'ghu_admin',
  repository = 'karasekpetr/photos',
) {
  return new GitHubPhotoStore(
    { apiUrl: 'https://api.github.com', repository, token },
    github.fetch,
  );
}

describe('ukládání fotografií do GitHubu', () => {
  test('zapíše víc souborů jedním commitem a obsah nezmění', async () => {
    const github = new FakeGitHub({ 'README.md': 'x' });
    const bytes = Uint8Array.from({ length: 70_000 }, (_, index) => index % 256);
    const sha = await store(github).createBlob(bytes);

    await store(github).commit('Přidat', [
      { path: 'public/a/1.webp', sha },
      { path: 'public/a/1-nahled.webp', sha },
    ]);

    expect(github.log).toEqual(['Přidat', 'Začátek']);
    expect(github.files).toEqual([
      'README.md',
      'public/a/1-nahled.webp',
      'public/a/1.webp',
    ]);
    expect(new Uint8Array(github.blobs.get(sha)!)).toEqual(bytes);
  });

  test('při souběžném commitu zápis zopakuje a cizí změnu neztratí', async () => {
    const github = new FakeGitHub({ 'README.md': 'x' });
    const sha = await store(github).createBlob(new Uint8Array([1]));
    github.beforeRefUpdate = () => {
      github.beforeRefUpdate = null;
      github.pushFile('public/cizi.webp');
    };

    await store(github).commit('Přidat', [{ path: 'public/moje.webp', sha }]);

    expect(github.files).toEqual(['README.md', 'public/cizi.webp', 'public/moje.webp']);
  });

  test('smaže existující soubory a už chybějící přeskočí', async () => {
    const github = new FakeGitHub({ 'public/a/1.webp': '1', 'public/a/2.webp': '2' });

    await store(github).commit('Smazat', [
      { path: 'public/a/1.webp', sha: null },
      { path: 'public/a/neni.webp', sha: null },
      { path: 'public/jina/neni.webp', sha: null },
    ]);
    expect(github.files).toEqual(['public/a/2.webp']);

    await store(github).commit('Znovu', [{ path: 'public/a/1.webp', sha: null }]);
    expect(github.log).toEqual(['Smazat', 'Začátek']);
  });

  test('chyby GitHubu převede na srozumitelné české zprávy', async () => {
    const github = new FakeGitHub();
    const bytes = new Uint8Array([1]);

    await expect(store(github, 'ghu_prosly').createBlob(bytes)).rejects.toMatchObject({
      status: 401,
      message: expect.stringContaining('vypršelo'),
    });
    await expect(
      store(github, 'ghu_admin', 'nekdo/jiny').createBlob(bytes),
    ).rejects.toMatchObject({
      status: 502,
      message: expect.stringContaining('přístup'),
    });
    github.offline = true;
    await expect(store(github).createBlob(bytes)).rejects.toMatchObject({
      status: 502,
      message: expect.stringContaining('neodpovídá'),
    });
  });
});
