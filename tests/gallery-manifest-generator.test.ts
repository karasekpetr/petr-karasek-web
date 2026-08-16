import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

const temporaryDirectories: string[] = [];
const repositoryRoot = resolve(import.meta.dirname, '..');

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { force: true, recursive: true })),
  );
});

async function createFixture() {
  const directory = await mkdtemp(join(tmpdir(), 'gallery-manifest-'));
  temporaryDirectories.push(directory);

  const galleriesDirectory = join(directory, 'galleries');
  await mkdir(join(galleriesDirectory, 'a-empty'), { recursive: true });
  await mkdir(join(galleriesDirectory, 'z-photos'), { recursive: true });
  await cp(
    join(repositoryRoot, 'public', 'galleries', 'toulky-krajinou', 'img1.jpeg'),
    join(galleriesDirectory, 'z-photos', 'zebra.jpeg'),
  );
  await cp(
    join(repositoryRoot, 'public', 'galleries', 'ticha-setkani', 'img2.webp'),
    join(galleriesDirectory, 'z-photos', 'apple.webp'),
  );
  await writeFile(join(galleriesDirectory, 'z-photos', 'notes.txt'), 'not an image');
  await writeFile(
    join(galleriesDirectory, 'z-photos', 'tiny.png'),
    Buffer.from(
      '89504e470d0a1a0a0000000d49484452000000020000000308000000009c81815d0000000b49444154789c636080020000090001fb52b8a90000000049454e44ae426082',
      'hex',
    ),
  );

  return {
    directory,
    galleriesDirectory,
    outputFile: join(directory, 'gallery-manifest.ts'),
  };
}

function generateManifest(galleriesDirectory: string, outputFile: string) {
  return execFileSync(
    process.execPath,
    ['scripts/generate-gallery-manifest.mjs', galleriesDirectory, outputFile],
    { cwd: repositoryRoot, encoding: 'utf8', stdio: 'pipe' },
  );
}

describe('gallery manifest generator', () => {
  test('keeps the five source images in their gallery folders without changing their bytes', async () => {
    const expectedAssets = [
      [
        'toulky-krajinou/img1.jpeg',
        '577810E75A4F3C5C5ADFCC4394BAD67FFF2E6D9E0FD7D0752CE2731A13DCE2E0',
      ],
      [
        'toulky-krajinou/img5.jpg',
        '6E5481C79D87F0F9E16A360C9AF93FC1AC651000D48593479310F4E8A01708D4',
      ],
      [
        'toulky-krajinou/img3.jpeg',
        '89401C9DD8D023F8F3AB4FDC264EE7FB87B7562980F2DA28465A4E5D3A644005',
      ],
      [
        'ticha-setkani/img2.webp',
        '5221CC89BFA58A9D6AC6E15FE1CB99BED0E182DB28777294F45B83E2C0022A00',
      ],
      [
        'ticha-setkani/img4.jpg',
        '9C175708CD552B7ACEFBCB73E1C9250F1173F2B59CB6E9B2E1FE9C1EE29E3E86',
      ],
    ] as const;

    const hashes = await Promise.all(
      expectedAssets.map(async ([filePath]) =>
        createHash('sha256')
          .update(await readFile(join(repositoryRoot, 'public', 'galleries', filePath)))
          .digest('hex')
          .toUpperCase(),
      ),
    );

    expect(hashes).toEqual(expectedAssets.map(([, hash]) => hash));
  });

  test('writes supported image metadata in deterministic folder and filename order', async () => {
    const { galleriesDirectory, outputFile } = await createFixture();

    generateManifest(galleriesDirectory, outputFile);

    await expect(readFile(outputFile, 'utf8')).resolves
      .toContain(`export const galleryManifest = [
  {
    folder: 'a-empty',
    photos: [],
  },
  {
    folder: 'z-photos',
    photos: [
      {
        filename: 'apple.webp',
        url: '/galleries/z-photos/apple.webp',
        width: 1360,
        height: 900,
        mimeType: 'image/webp',
      },
      {
        filename: 'tiny.png',
        url: '/galleries/z-photos/tiny.png',
        width: 2,
        height: 3,
        mimeType: 'image/png',
      },
      {
        filename: 'zebra.jpeg',
        url: '/galleries/z-photos/zebra.jpeg',
        width: 2560,
        height: 1544,
        mimeType: 'image/jpeg',
      },
    ],
  },
] as const satisfies readonly GalleryAssetFolder[];`);
  });

  test('fails with the supported filename when its image bytes are malformed', async () => {
    const { galleriesDirectory, outputFile } = await createFixture();
    await writeFile(join(galleriesDirectory, 'z-photos', 'broken.jpg'), 'not a JPEG');

    expect(() => generateManifest(galleriesDirectory, outputFile)).toThrow(
      /Malformed JPEG image: z-photos\/broken\.jpg/,
    );
  });

  test('fails when a PNG is truncated after its dimension fields', async () => {
    const { galleriesDirectory, outputFile } = await createFixture();
    await writeFile(
      join(galleriesDirectory, 'z-photos', 'broken.png'),
      Buffer.from('89504e470d0a1a0a0000000d494844520000000200000003', 'hex'),
    );

    expect(() => generateManifest(galleriesDirectory, outputFile)).toThrow(
      /Malformed PNG image: z-photos\/broken\.png/,
    );
  });

  test('fails when a JPEG is truncated after its dimensions but before scan completion and EOI', async () => {
    const { galleriesDirectory, outputFile } = await createFixture();
    const source = await readFile(
      join(repositoryRoot, 'public', 'galleries', 'toulky-krajinou', 'img1.jpeg'),
    );
    await writeFile(
      join(galleriesDirectory, 'z-photos', 'truncated.jpeg'),
      source.subarray(0, source.length - 2),
    );

    expect(() => generateManifest(galleriesDirectory, outputFile)).toThrow(
      /Malformed JPEG image: z-photos\/truncated\.jpeg/,
    );
  });

  test('fails when a WebP RIFF container is truncated after a VP8X chunk', async () => {
    const { galleriesDirectory, outputFile } = await createFixture();
    await writeFile(
      join(galleriesDirectory, 'z-photos', 'broken.webp'),
      Buffer.from([
        0x52, 0x49, 0x46, 0x46, 0x17, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56,
        0x50, 0x38, 0x58, 0x0a, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00,
        0x00, 0x00, 0x01, 0x00,
      ]),
    );

    expect(() => generateManifest(galleriesDirectory, outputFile)).toThrow(
      /Malformed WebP image: z-photos\/broken\.webp/,
    );
  });

  test('fails when a length-consistent WebP has no VP8 image payload', async () => {
    const { galleriesDirectory, outputFile } = await createFixture();
    await writeFile(
      join(galleriesDirectory, 'z-photos', 'vp8x-only.webp'),
      Buffer.from([
        0x52, 0x49, 0x46, 0x46, 0x16, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56,
        0x50, 0x38, 0x58, 0x0a, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00,
        0x00, 0x00, 0x01, 0x00,
      ]),
    );

    expect(() => generateManifest(galleriesDirectory, outputFile)).toThrow(
      /Malformed WebP image: z-photos\/vp8x-only\.webp/,
    );
  });

  test('fails when a lossy WebP declares zero dimensions', async () => {
    const { galleriesDirectory, outputFile } = await createFixture();
    await writeFile(
      join(galleriesDirectory, 'z-photos', 'zero.webp'),
      Buffer.from([
        0x52, 0x49, 0x46, 0x46, 0x18, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56,
        0x50, 0x38, 0x20, 0x0b, 0x00, 0x00, 0x00, 0x20, 0x00, 0x00, 0x9d, 0x01, 0x2a,
        0x00, 0x00, 0x01, 0x00, 0x00, 0x00,
      ]),
    );

    expect(() => generateManifest(galleriesDirectory, outputFile)).toThrow(
      /Malformed WebP image: z-photos\/zero\.webp/,
    );
  });

  test('fails when a lossy WebP frame payload is shorter than its declared partition', async () => {
    const { galleriesDirectory, outputFile } = await createFixture();
    await writeFile(
      join(galleriesDirectory, 'z-photos', 'incomplete.webp'),
      Buffer.from([
        0x52, 0x49, 0x46, 0x46, 0x16, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56,
        0x50, 0x38, 0x20, 0x0a, 0x00, 0x00, 0x00, 0x20, 0x00, 0x00, 0x9d, 0x01, 0x2a,
        0x01, 0x00, 0x01, 0x00,
      ]),
    );

    expect(() => generateManifest(galleriesDirectory, outputFile)).toThrow(
      /Malformed WebP image: z-photos\/incomplete\.webp/,
    );
  });

  test('produces identical output on repeat generation', async () => {
    const { galleriesDirectory, outputFile } = await createFixture();

    generateManifest(galleriesDirectory, outputFile);
    const firstOutput = await readFile(outputFile, 'utf8');
    generateManifest(galleriesDirectory, outputFile);

    await expect(readFile(outputFile, 'utf8')).resolves.toBe(firstOutput);
  });
});
