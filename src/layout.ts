export interface SizedItem {
  id: string;
  width: number;
  height: number;
}

export interface LayoutOptions {
  gap: number;
  targetRowHeight: number;
  stackBelow: number;
}

export interface LayoutItem<T extends SizedItem> {
  item: T;
  width: number;
  height: number;
}

export interface LayoutRow<T extends SizedItem> {
  height: number;
  items: Array<LayoutItem<T>>;
}

/** O kolik smí být řádek vyšší než cílová výška, aby zaplnil šířku; samotná fotka víc. */
const ROW_STRETCH = 1.4;
const SINGLE_STRETCH = 2;

function sizeRow<T extends SizedItem>(
  items: T[],
  containerWidth: number,
  { gap, targetRowHeight }: LayoutOptions,
): LayoutRow<T> {
  const ratioTotal = items.reduce((sum, item) => sum + item.width / item.height, 0);
  const fullWidth = containerWidth - gap * (items.length - 1);
  const maximum = targetRowHeight * (items.length === 1 ? SINGLE_STRETCH : ROW_STRETCH);
  // Pár fotografií na výšku by na celou šířku narostlo přes obrazovku.
  const availableWidth = Math.min(fullWidth, Math.round(maximum * ratioTotal));
  const height = Math.round(availableWidth / ratioTotal);
  let usedWidth = 0;

  const layoutItems = items.map((item, index) => {
    const isLast = index === items.length - 1;
    const width = isLast
      ? availableWidth - usedWidth
      : Math.round((item.width / item.height) * height);
    usedWidth += width;
    return { item, width, height };
  });

  return { height, items: layoutItems };
}

export function calculateJustifiedRows<T extends SizedItem>(
  items: T[],
  containerWidth: number,
  options: LayoutOptions,
): Array<LayoutRow<T>> {
  if (containerWidth <= 0 || items.length === 0) return [];

  if (containerWidth < options.stackBelow) {
    return items.map((item) => ({
      height: Math.round(containerWidth / (item.width / item.height)),
      items: [
        {
          item,
          width: containerWidth,
          height: Math.round(containerWidth / (item.width / item.height)),
        },
      ],
    }));
  }

  const rows: Array<LayoutRow<T>> = [];
  let currentRow: T[] = [];
  let ratioTotal = 0;

  items.forEach((item, index) => {
    currentRow.push(item);
    ratioTotal += item.width / item.height;
    const projectedWidth =
      ratioTotal * options.targetRowHeight + options.gap * (currentRow.length - 1);
    const isLast = index === items.length - 1;

    if (projectedWidth >= containerWidth || isLast) {
      rows.push(sizeRow(currentRow, containerWidth, options));
      currentRow = [];
      ratioTotal = 0;
    }
  });

  const lastRow = rows.at(-1);
  if (rows.length > 1 && lastRow?.items.length === 1) {
    const orphan = rows.pop()!.items[0].item;
    const previousItems = rows.pop()!.items.map((layoutItem) => layoutItem.item);

    if (previousItems.length <= 2) {
      rows.push(sizeRow([...previousItems, orphan], containerWidth, options));
    } else {
      const companion = previousItems.pop()!;
      rows.push(sizeRow(previousItems, containerWidth, options));
      rows.push(sizeRow([companion, orphan], containerWidth, options));
    }
  }

  return rows;
}
