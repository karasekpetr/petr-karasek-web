import { deflateSync } from 'node:zlib';

export interface TiffOptions {
  width: number;
  height: number;
  /** Vzorky po bodech, u planar se rozdělí do rovin. */
  samples: number[];
  samplesPerPixel?: number;
  bits?: 8 | 16;
  bigEndian?: boolean;
  planar?: boolean;
  predictor?: boolean;
  zip?: boolean;
  rowsPerStrip?: number;
  photometric?: number;
  tags?: Record<number, number[]>;
}

/** Zapíše varianty TIFF, které sharp vytvořit neumí (Photoshop na Macu apod.). */
export function writeTiff(options: TiffOptions): Uint8Array<ArrayBuffer> {
  const { width, height, samples, bits = 8, samplesPerPixel = 3 } = options;
  const little = !options.bigEndian;
  const rowsPerStrip = options.rowsPerStrip ?? height;
  const planes = options.planar
    ? Array.from({ length: samplesPerPixel }, (_, plane) =>
        samples.filter((_value, index) => index % samplesPerPixel === plane),
      )
    : [samples];
  const distance = options.planar ? 1 : samplesPerPixel;
  const rowLength = width * distance;
  const strips = planes.flatMap((plane) =>
    Array.from({ length: Math.ceil(height / rowsPerStrip) }, (_, strip) => {
      const values = plane.slice(
        strip * rowsPerStrip * rowLength,
        (strip + 1) * rowsPerStrip * rowLength,
      );
      const bytes = new Uint8Array((values.length * bits) / 8);
      const view = new DataView(bytes.buffer);
      values.forEach((value, index) => {
        const isFirst = index % rowLength < distance;
        const stored =
          options.predictor && !isFirst ? value - values[index - distance] : value;
        if (bits === 8) view.setUint8(index, stored);
        else view.setUint16(index * 2, stored & 0xffff, little);
      });
      return options.zip ? new Uint8Array(deflateSync(bytes)) : bytes;
    }),
  );

  const offsets: number[] = [];
  let end = 8;
  for (const strip of strips) {
    offsets.push(end);
    end += strip.length + (strip.length % 2);
  }
  const tags: Record<number, number[]> = {
    256: [width],
    257: [height],
    258: Array.from({ length: samplesPerPixel }, () => bits),
    259: [options.zip ? 8 : 1],
    262: [options.photometric ?? 2],
    273: offsets,
    277: [samplesPerPixel],
    278: [rowsPerStrip],
    279: strips.map((strip) => strip.length),
    284: [options.planar ? 2 : 1],
    317: [options.predictor ? 2 : 1],
    ...options.tags,
  };
  const entries = Object.entries(tags).map(([tag, values]) => ({
    tag: Number(tag),
    values,
    isLong: Number(tag) === 273 || Number(tag) === 279,
  }));
  const directory = end;
  let extra = directory + 2 + entries.length * 12 + 4;
  const size = entries.reduce(
    (total, { values, isLong }) => total + values.length * (isLong ? 4 : 2) + 2,
    extra,
  );
  const file = new Uint8Array(size);
  const view = new DataView(file.buffer);
  file.set(new TextEncoder().encode(little ? 'II' : 'MM'));
  view.setUint16(2, 42, little);
  view.setUint32(4, directory, little);
  strips.forEach((strip, index) => file.set(strip, offsets[index]));
  view.setUint16(directory, entries.length, little);
  entries.forEach(({ tag, values, isLong }, index) => {
    const entry = directory + 2 + index * 12;
    const bytes = values.length * (isLong ? 4 : 2);
    view.setUint16(entry, tag, little);
    view.setUint16(entry + 2, isLong ? 4 : 3, little);
    view.setUint32(entry + 4, values.length, little);
    let start = entry + 8;
    if (bytes > 4) {
      view.setUint32(entry + 8, extra, little);
      start = extra;
      extra += bytes + (bytes % 4);
    }
    values.forEach((value, position) => {
      if (isLong) view.setUint32(start + position * 4, value, little);
      else view.setUint16(start + position * 2, value, little);
    });
  });
  return file;
}
