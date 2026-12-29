import { describe, expect, test } from 'vitest';

describe('calculateJustifiedRows', () => {
  test('fills a desktop row exactly while preserving every aspect ratio', async () => {
    const { calculateJustifiedRows } = await import('../src/layout');
    const items = [
      { id: 'wide', width: 2_000, height: 1_000 },
      { id: 'square-a', width: 1_000, height: 1_000 },
      { id: 'square-b', width: 1_000, height: 1_000 },
    ];

    const [row] = calculateJustifiedRows(items, 1_000, {
      gap: 10,
      targetRowHeight: 300,
      stackBelow: 640,
    });

    expect(row.items.map(({ width, height }) => [width, height])).toEqual([
      [490, 245],
      [245, 245],
      [245, 245],
    ]);
    expect(row.items.reduce((sum, item) => sum + item.width, 20)).toBe(1_000);
  });

  test('stacks complete uncropped images on narrow screens', async () => {
    const { calculateJustifiedRows } = await import('../src/layout');
    const rows = calculateJustifiedRows(
      [
        { id: 'wide', width: 2_000, height: 1_000 },
        { id: 'portrait', width: 1_000, height: 2_000 },
      ],
      500,
      { gap: 8, targetRowHeight: 300, stackBelow: 640 },
    );

    expect(
      rows.map((row) => row.items.map(({ width, height }) => [width, height])),
    ).toEqual([[[500, 250]], [[500, 1_000]]]);
  });

  test('nenechá fotografie na výšku přerůst obrazovku', async () => {
    const { calculateJustifiedRows } = await import('../src/layout');
    const options = { gap: 12, targetRowHeight: 360, stackBelow: 640 };
    const portrait = (id: string) => ({ id, width: 1_000, height: 1_500 });
    const landscape = (id: string) => ({ id, width: 1_500, height: 1_000 });

    const [single] = calculateJustifiedRows([portrait('a')], 1_392, options);
    expect(single).toMatchObject({ height: 720, items: [{ width: 480 }] });

    const rows = calculateJustifiedRows(
      [...['a', 'b', 'c'].map(landscape), ...['d', 'e'].map(portrait)],
      1_392,
      options,
    );
    expect(rows[0].items.reduce((sum, item) => sum + item.width, 24)).toBe(1_392);
    expect(rows[1].height).toBe(504);
    expect(rows[1].items.map((item) => item.width)).toEqual([336, 336]);
  });

  test('rebalances a single orphan tile into the preceding desktop row', async () => {
    const { calculateJustifiedRows } = await import('../src/layout');
    const rows = calculateJustifiedRows(
      Array.from({ length: 5 }, (_, index) => ({
        id: String(index),
        width: 1_500,
        height: 1_000,
      })),
      1_000,
      { gap: 10, targetRowHeight: 400, stackBelow: 640 },
    );

    expect(rows.map((row) => row.items.length)).toEqual([2, 3]);
    expect(Math.max(...rows.map((row) => row.height))).toBeLessThan(500);
  });
});
