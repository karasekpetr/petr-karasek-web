import { calculateJustifiedRows, type LayoutOptions } from './layout';

interface GridItem {
  id: string;
  width: number;
  height: number;
  element: HTMLElement;
}

export function mountJustifiedGrid(
  container: HTMLElement,
  itemSelector: string,
  options: LayoutOptions,
): () => void {
  const items: GridItem[] = [
    ...container.querySelectorAll<HTMLElement>(itemSelector),
  ].map((element, index) => ({
    id: element.dataset.layoutId ?? String(index),
    width: Number(element.dataset.width),
    height: Number(element.dataset.height),
    element,
  }));

  const render = () => {
    const width = Math.round(container.getBoundingClientRect().width);
    if (width <= 0) return;
    const rows = calculateJustifiedRows(items, width, options);
    const fragment = document.createDocumentFragment();

    rows.forEach((row) => {
      const rowElement = document.createElement('div');
      rowElement.className = 'justified-row';
      rowElement.style.height = `${row.height}px`;
      rowElement.style.gap = `${options.gap}px`;
      row.items.forEach((layoutItem) => {
        layoutItem.item.element.style.width = `${layoutItem.width}px`;
        layoutItem.item.element.style.height = `${layoutItem.height}px`;
        rowElement.append(layoutItem.item.element);
      });
      fragment.append(rowElement);
    });

    container.replaceChildren(fragment);
  };

  const observer = new ResizeObserver(render);
  observer.observe(container);
  render();
  return () => observer.disconnect();
}
