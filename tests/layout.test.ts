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
