/**
 * Převod TIFF na PNG přímo v prohlížeči. Kromě Safari ho prohlížeče neotevřou a originál
 * nesmí opustit počítač. Barvy přepočítá prohlížeč podle profilu ICC vloženého do PNG.
 */

export interface ConvertedTiff {
  png: Blob;
  /** Rozměry původní fotografie po otočení. */
  width: number;
  height: number;
}

type Samples = Uint8Array | Uint16Array;

interface Layout {
  width: number;
  height: number;
  bits: number;
  samplesPerPixel: number;
  photometric: number;
  compression: number;
  predictor: number;
  planar: boolean;
  orientation: number;
  colorMap: number[];
  chunk: { width: number; height: number; offsets: number[]; lengths: number[] };
  icc: Uint8Array<ArrayBuffer> | null;
}

const TAG = {
  subfileType: 254,
  width: 256,
  height: 257,
  bits: 258,
  compression: 259,
  photometric: 262,
  stripOffsets: 273,
  orientation: 274,
  samplesPerPixel: 277,
  rowsPerStrip: 278,
  stripLengths: 279,
  planar: 284,
  predictor: 317,
  colorMap: 320,
  tileWidth: 322,
  tileHeight: 323,
  tileOffsets: 324,
  tileLengths: 325,
  sampleFormat: 339,
  icc: 34675,
};
const PHOTOMETRIC = { whiteIsZero: 0, blackIsZero: 1, rgb: 2, palette: 3, cmyk: 5 };
/** Součet bodů se musí vejít do 16 bitů, víc než 16 × 16 jich proto nesčítáme. */
const MAX_STEP = 16;

const unsupported = (reason: string) =>
  new Error(`${reason}, uložte TIFF v barvách RGB s 8 nebo 16 bity na kanál`);
const damaged = () => new Error('soubor TIFF je poškozený');

export async function isTiff(file: Blob): Promise<boolean> {
  const [a, b, c, d] = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  return (
    (a === 0x49 && b === 0x49 && c === 42 && d === 0) ||
    (a === 0x4d && b === 0x4d && c === 0 && d === 42)
  );
}

class Reader {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly littleEndian: boolean;
  private readonly view: DataView;

  constructor(buffer: ArrayBuffer) {
    this.bytes = new Uint8Array(buffer);
    this.view = new DataView(buffer);
    this.littleEndian = this.bytes[0] === 0x49;
  }

  short(offset: number): number {
    return this.view.getUint16(offset, this.littleEndian);
  }

  long(offset: number): number {
    return this.view.getUint32(offset, this.littleEndian);
  }

  slice(offset: number, length: number): Uint8Array<ArrayBuffer> {
    if (offset + length > this.bytes.length) throw damaged();
    return this.bytes.subarray(offset, offset + length);
  }

  /** Obrázky v souboru; hodnotu položky vrací funkce, protože většina potřeba není. */
  images(): Array<(tag: number) => number[]> {
    const images: Array<(tag: number) => number[]> = [];
    const visited = new Set<number>();
    let offset = this.long(4);
    while (offset !== 0 && !visited.has(offset)) {
      visited.add(offset);
      const entries = new Map<number, number>();
      const count = this.short(offset);
      for (let index = 0; index < count; index += 1) {
        const entry = offset + 2 + index * 12;
        entries.set(this.short(entry), entry);
      }
      images.push((tag) => {
        const entry = entries.get(tag);
        return entry === undefined ? [] : this.values(entry);
      });
      offset = this.long(offset + 2 + count * 12);
    }
    return images;
  }

  private values(entry: number): number[] {
    const size = { 1: 1, 3: 2, 4: 4, 7: 1 }[this.short(entry + 2)];
    const count = this.long(entry + 4);
    if (!size) return [];
    const start = size * count <= 4 ? entry + 8 : this.long(entry + 8);
    if (start + size * count > this.bytes.length) throw damaged();
    return Array.from({ length: count }, (_, index) => {
      const offset = start + index * size;
      if (size === 1) return this.bytes[offset];
      return size === 2 ? this.short(offset) : this.long(offset);
    });
  }
}

function readLayout(reader: Reader): Layout {
  // Zmenšené náhledy mají nastavený první bit. Soubor RAW jiný obrázek mít nemusí.
  const images = reader
    .images()
    .filter((read) => ((read(TAG.subfileType)[0] ?? 0) & 1) === 0);
  const area = (read: (tag: number) => number[]) =>
    (read(TAG.width)[0] ?? 0) * (read(TAG.height)[0] ?? 0);
  const [read] = images.sort((first, second) => area(second) - area(first));
  if (!read) throw unsupported('soubor neobsahuje celou fotografii');
  if (area(read) === 0) throw damaged();

  const one = (tag: number, fallback: number) => read(tag)[0] ?? fallback;
  const width = one(TAG.width, 0);
  const height = one(TAG.height, 0);
  const tiled = read(TAG.tileWidth).length > 0;
  const icc = Uint8Array.from(read(TAG.icc));
  const layout: Layout = {
    width,
    height,
    bits: one(TAG.bits, 1),
    samplesPerPixel: one(TAG.samplesPerPixel, 1),
    photometric: one(TAG.photometric, -1),
    compression: one(TAG.compression, 1),
    predictor: one(TAG.predictor, 1),
    planar: one(TAG.planar, 1) === 2,
    orientation: one(TAG.orientation, 1),
    colorMap: read(TAG.colorMap),
    chunk: tiled
      ? {
          width: one(TAG.tileWidth, 0),
          height: one(TAG.tileHeight, 0),
          offsets: read(TAG.tileOffsets),
          lengths: read(TAG.tileLengths),
        }
      : {
          width,
          height: Math.min(height, one(TAG.rowsPerStrip, height)),
          offsets: read(TAG.stripOffsets),
          lengths: read(TAG.stripLengths),
        },
    // Profil pro jiné barvy než RGB do PNG nepatří.
    icc: String.fromCharCode(...icc.subarray(16, 20)) === 'RGB ' ? icc : null,
  };

  const { photometric, samplesPerPixel, bits } = layout;
  if (photometric === PHOTOMETRIC.cmyk) throw unsupported('barvy CMYK převést neumíme');
  const isColor = photometric === PHOTOMETRIC.rgb && samplesPerPixel >= 3;
  const isGray =
    photometric === PHOTOMETRIC.whiteIsZero || photometric === PHOTOMETRIC.blackIsZero;
  const isPalette =
    photometric === PHOTOMETRIC.palette && bits === 8 && layout.colorMap.length === 768;
  if (!isColor && !isGray && !isPalette)
    throw unsupported('tyto barvy převést neumíme');
  if ((bits !== 8 && bits !== 16) || one(TAG.sampleFormat, 1) !== 1) {
    throw unsupported('tuto barevnou hloubku převést neumíme');
  }
  if (layout.predictor !== 1 && layout.predictor !== 2) throw damaged();
  if (layout.chunk.width === 0 || layout.chunk.height === 0) throw damaged();
  return layout;
}

// --- komprese ---

function unpackBits(source: Uint8Array, target: Uint8Array): void {
  let input = 0;
  let output = 0;
  while (input < source.length && output < target.length) {
    const code = source[input];
    input += 1;
    if (code < 128) {
      target.set(
        source.subarray(input, input + Math.min(code + 1, target.length - output)),
        output,
      );
      input += code + 1;
      output += code + 1;
    } else if (code > 128) {
      target.fill(source[input], output, output + 257 - code);
      input += 1;
      output += 257 - code;
    }
  }
}

function unpackLzw(source: Uint8Array, target: Uint8Array): void {
  const CLEAR = 256;
  const END = 257;
  // Každý kód je úsek už zapsaného výstupu: kde začíná a jak je dlouhý.
  const starts = new Uint32Array(4097);
  const lengths = new Uint32Array(4097);
  let next = END + 1;
  let size = 9;
  let previousStart = 0;
  let previousLength = 0;
  let output = 0;
  let bits = 0;
  let available = 0;
  let input = 0;
  while (output < target.length) {
    while (available < size) {
      if (input >= source.length) return;
      bits = ((bits << 8) | source[input]) & 0xffffff;
      input += 1;
      available += 8;
    }
    available -= size;
    const code = (bits >>> available) & ((1 << size) - 1);
    if (code === END) return;
    if (code === CLEAR) {
      next = END + 1;
      size = 9;
      previousLength = 0;
      continue;
    }
    if (code > next || (code === next && previousLength === 0)) throw damaged();
    const start = output;
    if (code < CLEAR) {
      target[output] = code;
      output += 1;
    } else {
      // Právě vznikající kód je předchozí úsek prodloužený o svůj první bajt.
      const from = code === next ? previousStart : starts[code];
      const length = code === next ? previousLength + 1 : lengths[code];
      const end = Math.min(target.length, output + length);
      for (let index = from; output < end; index += 1) {
        target[output] = target[index];
        output += 1;
      }
    }
    if (previousLength > 0 && next < 4096) {
      starts[next] = previousStart;
      lengths[next] = previousLength + 1;
      next += 1;
    }
    if (next + 1 >= 1 << size && size < 12) size += 1;
    previousStart = start;
    previousLength = output - start;
  }
}

async function inflate(
  source: Uint8Array<ArrayBuffer>,
  target: Uint8Array,
): Promise<void> {
  const reader = new Blob([source])
    .stream()
    .pipeThrough(new DecompressionStream('deflate'))
    .getReader();
  let output = 0;
  while (output < target.length) {
    const { done, value } = await reader.read();
    if (done) return;
    target.set(value.subarray(0, target.length - output), output);
    output += value.length;
  }
  // Některé programy za data přidávají výplň, na zbytku proto nezáleží.
  await reader.cancel().catch(() => undefined);
}

async function unpack(
  source: Uint8Array<ArrayBuffer>,
  compression: number,
  length: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const target = new Uint8Array(length);
  if (compression === 1) target.set(source.subarray(0, length));
  else if (compression === 5) unpackLzw(source, target);
  else if (compression === 8 || compression === 32946) await inflate(source, target);
  else if (compression === 32773) unpackBits(source, target);
  else {
    throw new Error(
      'tuto kompresi převést neumíme, uložte TIFF bez komprese, LZW nebo ZIP',
    );
  }
  return target;
}

function toSamples(
  bytes: Uint8Array<ArrayBuffer>,
  bits: number,
  littleEndian: boolean,
): Samples {
  if (bits === 8) return bytes;
  const samples = new Uint16Array(bytes.length >> 1);
  const [low, high] = littleEndian ? [0, 1] : [1, 0];
  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = bytes[2 * index + low] | (bytes[2 * index + high] << 8);
  }
  return samples;
}

/** Prediktor ukládá jen rozdíl proti sousednímu bodu vlevo. */
function undoPredictor(samples: Samples, rowLength: number, distance: number): void {
  for (let row = 0; row < samples.length; row += rowLength) {
    for (let index = row + distance; index < row + rowLength; index += 1) {
      samples[index] += samples[index - distance];
    }
  }
}

// --- zmenšení ---

/** Převede hodnotu vzorku na 0–255 pro výsledný kanál. */
function createTables(layout: Layout): Uint8Array[] {
  const { photometric, bits, colorMap } = layout;
  const size = 1 << bits;
  const table = (convert: (value: number) => number) =>
    Uint8Array.from({ length: size }, (_, value) => Math.round(convert(value)));
  if (photometric === PHOTOMETRIC.palette) {
    return [0, 1, 2].map((channel) =>
      table((value) => colorMap[channel * size + value] / 257),
    );
  }
  const scale = 255 / (size - 1);
  const shared = table((value) =>
    photometric === PHOTOMETRIC.whiteIsZero ? 255 - value * scale : value * scale,
  );
  return [shared, shared, shared];
}

/**
 * Sečte čtverce step × step bodů. Dekóduje se po částech, takže se celá fotografie
 * (u 45 Mpx a 16 bitů 270 MB) nikdy nedrží v paměti rozbalená.
 */
async function shrink(
  reader: Reader,
  layout: Layout,
  step: number,
): Promise<{ sums: Uint16Array; width: number; height: number }> {
  const { chunk, planar, samplesPerPixel, bits } = layout;
  const width = Math.floor(layout.width / step);
  const height = Math.floor(layout.height / step);
  const sums = new Uint16Array(width * height * 3);
  const tables = createTables(layout);
  const isColor = layout.photometric === PHOTOMETRIC.rgb;
  const columns = Math.ceil(layout.width / chunk.width);
  const rows = Math.ceil(layout.height / chunk.height);
  const perChunk = planar ? 1 : samplesPerPixel;
  const planes = planar && isColor ? 3 : 1;
  const rowLength = chunk.width * perChunk;

  for (let part = 0; part < columns * rows * planes; part += 1) {
    const plane = Math.floor(part / (columns * rows));
    const position = part % (columns * rows);
    const left = (position % columns) * chunk.width;
    const top = Math.floor(position / columns) * chunk.height;
    // Dlaždice jsou vždy celé, poslední pruh může být nižší.
    const chunkRows =
      columns > 1 || chunk.width !== layout.width
        ? chunk.height
        : Math.min(chunk.height, layout.height - top);
    const offset = chunk.offsets[part];
    const length = chunk.lengths[part] ?? reader.bytes.length - offset;
    if (offset === undefined) throw damaged();
    const samples = toSamples(
      await unpack(
        reader.slice(offset, length),
        layout.compression,
        (chunkRows * rowLength * bits) / 8,
      ),
      bits,
      reader.littleEndian,
    );
    if (layout.predictor === 2) undoPredictor(samples, rowLength, perChunk);

    const bottom = Math.min(top + chunkRows, height * step);
    const right = Math.min(left + chunk.width, width * step);
    for (let y = top; y < bottom; y += 1) {
      const target = Math.floor(y / step) * width;
      let source = (y - top) * rowLength;
      for (let x = left; x < right; x += 1) {
        const index = 3 * (target + Math.floor(x / step));
        if (planar && isColor) sums[index + plane] += tables[plane][samples[source]];
        else {
          sums[index] += tables[0][samples[source]];
          sums[index + 1] += tables[1][samples[isColor ? source + 1 : source]];
          sums[index + 2] += tables[2][samples[isColor ? source + 2 : source]];
        }
        source += perChunk;
      }
    }
  }
  return { sums, width, height };
}

/** Začátek a kroky čtení, aby po řádcích vznikla fotografie otočená podle značky. */
function orient(orientation: number, width: number, height: number) {
  const right = width - 1;
  const down = (height - 1) * width;
  const [start, column, row] = [
    [0, 1, width],
    [right, -1, width],
    [down + right, -1, -width],
    [down, 1, -width],
    [0, width, 1],
    [down, -width, 1],
    [down + right, -width, -1],
    [right, width, -1],
  ][orientation - 1] ?? [0, 1, width];
  const swapped = orientation >= 5 && orientation <= 8;
  return {
    start,
    column,
    row,
    swapped,
    width: swapped ? height : width,
    height: swapped ? width : height,
  };
}

// --- PNG ---

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit += 1) {
    crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return crc;
});

function pngChunk(name: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const chunk = new Uint8Array(data.length + 12);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length);
  chunk.set(new TextEncoder().encode(name), 4);
  chunk.set(data, 8);
  let crc = 0xffffffff;
  for (let index = 4; index < data.length + 8; index += 1) {
    crc = CRC_TABLE[(crc ^ chunk[index]) & 255] ^ (crc >>> 8);
  }
  view.setUint32(data.length + 8, (crc ^ 0xffffffff) >>> 0);
  return chunk;
}

/** Formát zlib bez komprese; PNG hned přečte prohlížeč, komprimovat ho by jen zdržovalo. */
function zlibStored(data: Uint8Array, prefix = new Uint8Array()): Uint8Array {
  const BLOCK = 65_535;
  const blocks = Math.max(1, Math.ceil(data.length / BLOCK));
  const result = new Uint8Array(prefix.length + 2 + blocks * 5 + data.length + 4);
  const view = new DataView(result.buffer);
  result.set(prefix);
  result.set([0x78, 0x01], prefix.length);
  let output = prefix.length + 2;
  for (let index = 0; index < blocks; index += 1) {
    const block = data.subarray(index * BLOCK, (index + 1) * BLOCK);
    result[output] = index === blocks - 1 ? 1 : 0;
    view.setUint16(output + 1, block.length, true);
    view.setUint16(output + 3, ~block.length & 0xffff, true);
    result.set(block, output + 5);
    output += 5 + block.length;
  }
  let a = 1;
  let b = 0;
  for (let index = 0; index < data.length;) {
    const end = Math.min(data.length, index + 3800);
    for (; index < end; index += 1) {
      a += data[index];
      b += a;
    }
    a %= 65_521;
    b %= 65_521;
  }
  view.setUint32(output, b * 65_536 + a);
  return result;
}

function encodePng(
  rows: Uint8Array,
  width: number,
  height: number,
  icc: Uint8Array | null,
): Blob {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 2], 8); // 8 bitů na kanál, RGB
  const iccName = new Uint8Array([0x69, 0x63, 0x63, 0, 0]); // „icc“ a metoda komprese
  return new Blob(
    [
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      pngChunk('IHDR', header),
      ...(icc ? [pngChunk('iCCP', zlibStored(icc, iccName))] : []),
      pngChunk('IDAT', zlibStored(rows)),
      pngChunk('IEND', new Uint8Array()),
    ],
    { type: 'image/png' },
  );
}

/** Převede TIFF na PNG, jehož delší strana neklesne pod minimum (když je tak velký). */
export async function tiffToPng(file: Blob, minimum: number): Promise<ConvertedTiff> {
  try {
    const reader = new Reader(await file.arrayBuffer());
    const layout = readLayout(reader);
    const step = Math.min(
      MAX_STEP,
      Math.max(1, Math.floor(Math.max(layout.width, layout.height) / minimum)),
      layout.width,
      layout.height,
    );
    const { sums, ...small } = await shrink(reader, layout, step);
    const view = orient(layout.orientation, small.width, small.height);
    const rows = new Uint8Array((view.width * 3 + 1) * view.height);
    const count = step * step;
    let output = 0;
    for (let y = 0; y < view.height; y += 1) {
      output += 1; // řádek PNG začíná typem filtru, 0 = žádný
      for (let x = 0; x < view.width; x += 1) {
        const source = 3 * (view.start + x * view.column + y * view.row);
        rows[output] = Math.round(sums[source] / count);
        rows[output + 1] = Math.round(sums[source + 1] / count);
        rows[output + 2] = Math.round(sums[source + 2] / count);
        output += 3;
      }
    }
    return {
      png: encodePng(rows, view.width, view.height, layout.icc),
      width: view.swapped ? layout.height : layout.width,
      height: view.swapped ? layout.width : layout.height,
    };
  } catch (error) {
    // Čtení za koncem souboru nebo vadná komprese.
    if (error instanceof RangeError || error instanceof TypeError) throw damaged();
    throw error;
  }
}
