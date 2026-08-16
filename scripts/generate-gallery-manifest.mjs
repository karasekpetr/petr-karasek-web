import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const imageTypes = new Map([
  ['.jpeg', 'image/jpeg'],
  ['.jpg', 'image/jpeg'],
  ['.png', 'image/png'],
  ['.webp', 'image/webp'],
]);

const compareNames = (first, second) => (first < second ? -1 : first > second ? 1 : 0);

function malformedImage(type, filePath, reason) {
  throw new Error(`Malformed ${type} image: ${filePath} (${reason})`);
}

function crc32(bytes) {
  let checksum = 0xffffffff;
  for (const byte of bytes) {
    checksum ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      checksum = (checksum >>> 1) ^ ((checksum & 1) === 0 ? 0 : 0xedb88320);
    }
  }
  return (checksum ^ 0xffffffff) >>> 0;
}

function readPngDimensions(bytes, filePath) {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (
    bytes.length < signature.length ||
    !signature.every((value, index) => bytes[index] === value)
  ) {
    malformedImage('PNG', filePath, 'missing PNG signature');
  }

  let offset = signature.length;
  let dimensions;
  let hasImageData = false;

  while (offset < bytes.length) {
    if (offset + 12 > bytes.length) {
      malformedImage('PNG', filePath, 'truncated chunk');
    }
    const chunkLength = bytes.readUInt32BE(offset);
    const chunkType = bytes.toString('ascii', offset + 4, offset + 8);
    const dataOffset = offset + 8;
    const crcOffset = dataOffset + chunkLength;
    const nextOffset = crcOffset + 4;
    if (nextOffset > bytes.length) {
      malformedImage('PNG', filePath, `truncated ${chunkType} chunk`);
    }
    if (
      bytes.readUInt32BE(crcOffset) !== crc32(bytes.subarray(offset + 4, crcOffset))
    ) {
      malformedImage('PNG', filePath, `invalid ${chunkType} chunk CRC`);
    }

    if (!dimensions) {
      if (chunkType !== 'IHDR' || chunkLength !== 13) {
        malformedImage('PNG', filePath, 'missing complete IHDR chunk');
      }
      const width = bytes.readUInt32BE(dataOffset);
      const height = bytes.readUInt32BE(dataOffset + 4);
      if (width === 0 || height === 0) {
        malformedImage('PNG', filePath, 'zero dimensions');
      }
      dimensions = { width, height };
    } else if (chunkType === 'IDAT') {
      hasImageData = true;
    } else if (chunkType === 'IEND') {
      if (chunkLength !== 0 || nextOffset !== bytes.length) {
        malformedImage('PNG', filePath, 'invalid IEND chunk');
      }
      if (!hasImageData) {
        malformedImage('PNG', filePath, 'missing IDAT chunk');
      }
      return dimensions;
    }

    offset = nextOffset;
  }

  malformedImage('PNG', filePath, 'missing IEND chunk');
}

function readJpegDimensions(bytes, filePath) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    malformedImage('JPEG', filePath, 'missing SOI marker');
  }

  const startOfFrameMarkers = new Set([
    0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
  ]);
  let offset = 2;
  let dimensions;
  let hasScan = false;
  let scanBytes = 0;

  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) {
      malformedImage('JPEG', filePath, 'expected marker');
    }
    while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
    if (offset >= bytes.length) {
      malformedImage('JPEG', filePath, 'truncated marker');
    }

    const marker = bytes[offset];
    offset += 1;
    if (marker === 0x00) malformedImage('JPEG', filePath, 'invalid marker');
    if (marker === 0xd9) {
      if (!dimensions) {
        malformedImage('JPEG', filePath, 'missing start-of-frame marker');
      }
      if (!hasScan || scanBytes === 0) {
        malformedImage('JPEG', filePath, 'missing image scan payload');
      }
      if (offset !== bytes.length) {
        malformedImage('JPEG', filePath, 'data after EOI marker');
      }
      return dimensions;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7))
      continue;
    if (offset + 2 > bytes.length) {
      malformedImage('JPEG', filePath, 'truncated marker segment');
    }

    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) {
      malformedImage('JPEG', filePath, 'invalid marker segment length');
    }
    if (startOfFrameMarkers.has(marker)) {
      if (length < 8)
        malformedImage('JPEG', filePath, 'truncated start-of-frame segment');
      const height = bytes.readUInt16BE(offset + 3);
      const width = bytes.readUInt16BE(offset + 5);
      if (width === 0 || height === 0)
        malformedImage('JPEG', filePath, 'zero dimensions');
      dimensions = { width, height };
    }
    offset += length;

    if (marker === 0xda) {
      hasScan = true;
      while (offset < bytes.length) {
        if (bytes[offset] !== 0xff) {
          scanBytes += 1;
          offset += 1;
          continue;
        }

        const markerOffset = offset;
        while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
        if (offset >= bytes.length) {
          malformedImage('JPEG', filePath, 'truncated image scan');
        }
        const scanMarker = bytes[offset];
        if (scanMarker === 0x00) {
          scanBytes += 1;
          offset += 1;
          continue;
        }
        if (scanMarker >= 0xd0 && scanMarker <= 0xd7) {
          offset += 1;
          continue;
        }
        offset = markerOffset;
        break;
      }
      if (offset >= bytes.length) {
        malformedImage('JPEG', filePath, 'missing EOI marker');
      }
    }
  }

  malformedImage('JPEG', filePath, 'missing EOI marker');
}

function readWebpDimensions(bytes, filePath) {
  if (
    bytes.length < 12 ||
    bytes.toString('ascii', 0, 4) !== 'RIFF' ||
    bytes.toString('ascii', 8, 12) !== 'WEBP'
  ) {
    malformedImage('WebP', filePath, 'missing RIFF/WEBP header');
  }
  if (bytes.readUInt32LE(4) !== bytes.length - 8) {
    malformedImage('WebP', filePath, 'invalid RIFF container length');
  }

  let offset = 12;
  let canvasDimensions;
  let imageDimensions;
  while (offset + 8 <= bytes.length) {
    const chunkType = bytes.toString('ascii', offset, offset + 4);
    const chunkLength = bytes.readUInt32LE(offset + 4);
    const payloadOffset = offset + 8;
    if (payloadOffset + chunkLength > bytes.length) {
      malformedImage('WebP', filePath, 'truncated chunk');
    }

    if (chunkType === 'VP8X') {
      if (chunkLength < 10) malformedImage('WebP', filePath, 'truncated VP8X chunk');
      const width = 1 + bytes.readUIntLE(payloadOffset + 4, 3);
      const height = 1 + bytes.readUIntLE(payloadOffset + 7, 3);
      canvasDimensions = { width, height };
    } else if (chunkType === 'VP8 ') {
      if (
        chunkLength < 10 ||
        bytes[payloadOffset + 3] !== 0x9d ||
        bytes[payloadOffset + 4] !== 0x01 ||
        bytes[payloadOffset + 5] !== 0x2a
      ) {
        malformedImage('WebP', filePath, 'invalid VP8 frame header');
      }
      const frameTag = bytes.readUIntLE(payloadOffset, 3);
      const firstPartitionLength = frameTag >>> 5;
      if (
        (frameTag & 1) !== 0 ||
        firstPartitionLength === 0 ||
        chunkLength < 10 + firstPartitionLength
      ) {
        malformedImage('WebP', filePath, 'incomplete VP8 frame payload');
      }
      imageDimensions = {
        width: bytes.readUInt16LE(payloadOffset + 6) & 0x3fff,
        height: bytes.readUInt16LE(payloadOffset + 8) & 0x3fff,
      };
      if (imageDimensions.width === 0 || imageDimensions.height === 0) {
        malformedImage('WebP', filePath, 'zero dimensions');
      }
    } else if (chunkType === 'VP8L') {
      if (chunkLength < 5 || bytes[payloadOffset] !== 0x2f) {
        malformedImage('WebP', filePath, 'invalid VP8L frame header');
      }
      const first = bytes[payloadOffset + 1];
      const second = bytes[payloadOffset + 2];
      const third = bytes[payloadOffset + 3];
      const fourth = bytes[payloadOffset + 4];
      imageDimensions = {
        width: 1 + first + ((second & 0x3f) << 8),
        height: 1 + (second >> 6) + (third << 2) + ((fourth & 0x0f) << 10),
      };
    }
    const nextOffset = payloadOffset + chunkLength + (chunkLength % 2);
    if (nextOffset > bytes.length) {
      malformedImage('WebP', filePath, 'truncated chunk padding');
    }
    offset = nextOffset;
  }

  if (offset !== bytes.length) {
    malformedImage('WebP', filePath, 'truncated chunk header');
  }

  if (!imageDimensions) {
    malformedImage('WebP', filePath, 'missing VP8 image payload chunk');
  }
  return canvasDimensions ?? imageDimensions;
}

function readDimensions(bytes, mimeType, filePath) {
  if (mimeType === 'image/jpeg') return readJpegDimensions(bytes, filePath);
  if (mimeType === 'image/png') return readPngDimensions(bytes, filePath);
  return readWebpDimensions(bytes, filePath);
}

function quote(value) {
  return `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
}

function renderManifest(folders) {
  const renderedFolders = folders
    .map((folder) => {
      const photos = folder.photos
        .map(
          (photo) =>
            `      {\n        filename: ${quote(photo.filename)},\n        url: ${quote(photo.url)},\n        width: ${photo.width},\n        height: ${photo.height},\n        mimeType: ${quote(photo.mimeType)},\n      },`,
        )
        .join('\n');
      return `  {\n    folder: ${quote(folder.folder)},\n    photos: [${photos ? `\n${photos}\n    ` : ''}],\n  },`;
    })
    .join('\n');

  return `// This file is generated by scripts/generate-gallery-manifest.mjs. Do not edit manually.\n\nexport interface GalleryAsset {\n  filename: string;\n  url: string;\n  width: number;\n  height: number;\n  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';\n}\n\nexport interface GalleryAssetFolder {\n  folder: string;\n  photos: readonly GalleryAsset[];\n}\n\nexport const galleryManifest = [\n${renderedFolders}\n] as const satisfies readonly GalleryAssetFolder[];\n`;
}

async function scanGalleries(galleriesDirectory) {
  const folders = (await readdir(galleriesDirectory, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .sort((first, second) => compareNames(first.name, second.name));

  return Promise.all(
    folders.map(async (folder) => {
      const folderDirectory = resolve(galleriesDirectory, folder.name);
      const files = (await readdir(folderDirectory, { withFileTypes: true }))
        .filter((entry) => entry.isFile())
        .sort((first, second) => compareNames(first.name, second.name));
      const photos = [];

      for (const file of files) {
        const mimeType = imageTypes.get(extname(file.name).toLowerCase());
        if (!mimeType) continue;
        const relativePath = `${folder.name}/${file.name}`;
        const bytes = await readFile(resolve(folderDirectory, file.name));
        const dimensions = readDimensions(bytes, mimeType, relativePath);
        photos.push({
          filename: file.name,
          url: `/galleries/${relativePath}`,
          mimeType,
          ...dimensions,
        });
      }

      return { folder: folder.name, photos };
    }),
  );
}

async function main() {
  const scriptDirectory = dirname(fileURLToPath(import.meta.url));
  const repositoryRoot = resolve(scriptDirectory, '..');
  const galleriesDirectory = resolve(
    process.argv[2] ?? resolve(repositoryRoot, 'public/galleries'),
  );
  const outputFile = resolve(
    process.argv[3] ?? resolve(repositoryRoot, 'src/generated/gallery-manifest.ts'),
  );
  const folders = await scanGalleries(galleriesDirectory);
  await mkdir(dirname(outputFile), { recursive: true });
  await writeFile(outputFile, renderManifest(folders));
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
